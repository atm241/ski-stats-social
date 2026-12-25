import Ionicons from "@expo/vector-icons/Ionicons";
import { File } from "expo-file-system";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, View } from "react-native";
import type { ApiUploadFile, ApiUploadResponse } from "@shared/apiTypes";
import { feet, prettyDate } from "@shared/format";
import { type ImportFile, importFiles, type ImportQueue, summarizeImport } from "@shared/import/importFiles";
import { Button, Card, Loading, Section, useStyles } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { enableHealthSync, healthSupported, loadState, syncHealth } from "@/lib/health";
import { takeOpenedFiles } from "@/lib/openedFiles";
import { useTheme } from "@/lib/theme";

const GUIDES = [
  {
    app: "Slopes",
    steps: [
      "One day: Logbook → open the day → ••• → Export As → GPX File, then choose Gapr. If Gapr isn't listed, save it to Files and choose it above.",
      "A whole season: tap Choose files and look for the Slopes folder in iCloud Drive or On My iPhone. Select every .slopes file.",
    ],
  },
  { app: "Ski Tracks", steps: ["Open a day → Share or Export → .skiz or .kmz. Save it to Files, then choose it above."] },
  { app: "Garmin", steps: ["On the Garmin Connect website, open the activity → settings → Export to GPX or Export Original. Then choose the file above."] },
  {
    app: "Strava",
    steps: ["On the Strava website: Settings → My Account → Download or Delete Your Account → Request Your Archive. Strava emails you a .zip to choose above. Only ski and snowboard days are added."],
  },
];

/** "Bring in past days": Apple Health, files from other ski apps, and files shared to Gapr from them. */
export default function ImportScreen() {
  const { colors: C } = useTheme();
  const s = useStyles();
  const { ready, token } = useAuth();
  if (!ready) return <Loading />;
  if (!token)
    return (
      <View style={[s.center, { gap: 14 }]}>
        <Text style={{ color: C.inkSoft, textAlign: "center" }}>Sign in, and your past days are added to your account.</Text>
        <Button title="Sign in" onPress={() => router.push("/sign-in")} />
      </View>
    );
  return <Import token={token} />;
}

function Import({ token }: { token: string }) {
  const { colors: C } = useTheme();
  const s = useStyles();
  const { opened } = useLocalSearchParams<{ opened?: string }>();
  const [results, setResults] = useState<ApiUploadFile[]>([]);
  const [reading, setReading] = useState(0);
  const [busy, setBusy] = useState(false);
  const [unfinished, setUnfinished] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);
  const queue = useRef<ImportQueue>({ files: [], tracks: [] });

  /** Imports these files and whatever an earlier run couldn't finish. */
  const run = useCallback(
    async (files: ImportFile[] = []) => {
      queue.current.files.push(...files);
      if (running.current) return; // the run in progress carries on with them
      running.current = true;
      setBusy(true);
      setError(null);
      const send = async (tracks: { name: string; gpx: string }[]) => {
        try {
          return (await api<ApiUploadResponse>("/api/uploads", { method: "POST", token, body: JSON.stringify({ source: "web", files: tracks }) })).results;
        } catch (e) {
          throw e instanceof ApiError ? e : new Error("Check your connection.");
        }
      };
      let failure: string | undefined;
      do {
        const next = queue.current;
        queue.current = { files: [], tracks: [] };
        const { left, error } = await importFiles(next, send, (r) => setResults((prev) => [...prev, ...r]), setReading);
        queue.current = { files: [...left.files, ...queue.current.files], tracks: left.tracks };
        failure = error;
      } while (!failure && queue.current.files.length);
      setUnfinished(Boolean(failure));
      setError(failure ?? null);
      setBusy(false);
      running.current = false;
    },
    [token],
  );

  // files shared to Gapr from another app, now or while signed out; `opened` changes with each one
  useEffect(() => {
    const files = takeOpenedFiles();
    if (files.length) void run(files);
  }, [opened, run]);

  const choose = async () => {
    try {
      const files = await pickFiles();
      if (files.length) await run(files);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't open the file picker.");
    }
  };

  const { days, duplicates, problems } = summarizeImport(results);
  const nothingNew = !busy && !error && results.length > 0 && days.length === 0;
  const soft = { color: C.inkSoft, fontSize: 14, lineHeight: 20 } as const;

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 40 }}>
      {(busy || results.length > 0 || error) && (
        <Card style={{ marginTop: 16 }}>
          <View style={{ padding: 16, gap: 8 }} accessibilityLiveRegion="polite">
            {(days.length > 0 || busy) && (
              <Text style={{ color: C.ink, fontSize: 22, fontWeight: "700" }}>
                {days.length} {days.length === 1 ? "day" : "days"} added
              </Text>
            )}
            {days.length > 0 && <Text style={{ color: C.vert, fontSize: 16, fontWeight: "600", fontVariant: ["tabular-nums"] }}>+{feet(days.reduce((sum, d) => sum + d.verticalM, 0))} ft</Text>}
            {nothingNew && <Text style={{ color: C.ink, fontSize: 17, fontWeight: "600" }}>No new days</Text>}
            {duplicates > 0 && (
              <Text style={soft}>
                {duplicates} {duplicates === 1 ? "was" : "were"} already in Gapr.
              </Text>
            )}
            {busy && (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <ActivityIndicator color={C.accent} />
                <Text style={[soft, { flex: 1 }]}>{reading > 1 ? `Working through your files, ${reading} to go. ` : "Measuring your runs. "}Keep Gapr open.</Text>
              </View>
            )}
            {!busy && error && (
              <>
                <Text accessibilityRole="alert" style={{ color: C.bad, fontSize: 14, lineHeight: 20 }}>
                  {unfinished ? `Some days aren't in yet. ${error}` : error}
                </Text>
                {unfinished && <Button title="Try again" onPress={() => void run()} />}
              </>
            )}
          </View>
          {days.map((d) => (
            <Pressable
              key={d.id}
              onPress={() => router.push({ pathname: "/day/[id]", params: { id: d.id } })}
              accessibilityRole="button"
              style={({ pressed }) => [s.row, { borderBottomWidth: 0, borderTopWidth: 0.5, borderTopColor: C.line }, pressed && { backgroundColor: C.raised }]}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.title} numberOfLines={1}>
                  {d.resortName ?? "Backcountry"}
                </Text>
                <Text style={s.sub}>
                  {prettyDate(d.localDate)}
                  {d.flagged ? " · needs review" : ""}
                </Text>
              </View>
              <Text style={{ color: C.vert, fontWeight: "600", fontVariant: ["tabular-nums"] }}>+{feet(d.verticalM)} ft</Text>
            </Pressable>
          ))}
          {problems.map((p, i) => (
            <View key={i} style={[s.row, { borderBottomWidth: 0, borderTopWidth: 0.5, borderTopColor: C.line }]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.title} numberOfLines={1}>
                  {p.fileName}
                </Text>
                <Text style={s.sub}>{p.text}</Text>
              </View>
            </View>
          ))}
        </Card>
      )}

      {healthSupported && <FromHealth token={token} />}

      <Section title="From another ski app">
        <View style={{ paddingHorizontal: 16, gap: 10 }}>
          <Text style={soft}>Files from Slopes, Ski Tracks, Garmin or Strava, or any GPX. Pick as many as you like.</Text>
          <Button title="Choose files" onPress={() => void choose()} disabled={busy} />
        </View>
      </Section>

      <Section title="Where to find your files">
        <Card>
          {GUIDES.map((g, i) => (
            <Guide key={g.app} {...g} last={i === GUIDES.length - 1} />
          ))}
        </Card>
      </Section>
    </ScrollView>
  );
}

function Guide({ app, steps, last }: { app: string; steps: string[]; last: boolean }) {
  const { colors: C } = useTheme();
  const s = useStyles();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ borderBottomWidth: last ? 0 : 0.5, borderBottomColor: C.line }}>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [s.row, { borderBottomWidth: 0, minHeight: 48 }, pressed && { backgroundColor: C.raised }]}
      >
        <Text style={[s.title, { flex: 1 }]}>{app}</Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={C.inkFaint} />
      </Pressable>
      {open && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 8 }}>
          {steps.map((step) => (
            <Text key={step} style={{ color: C.inkSoft, fontSize: 14, lineHeight: 20 }}>
              {step}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}

function FromHealth({ token }: { token: string }) {
  const { colors: C } = useTheme();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Ski and snowboard workouts with a GPS route, from your Apple Watch or from apps that save them to Health. New ones are added on their own after this.");

  const add = async () => {
    setBusy(true);
    try {
      if (!loadState().enabled) await enableHealthSync();
      setStatus((await syncHealth(token, setStatus)).message);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="From Apple Health">
      <View style={{ paddingHorizontal: 16, gap: 10 }}>
        <Text style={{ color: C.inkSoft, fontSize: 14, lineHeight: 20 }}>{status}</Text>
        <Button title={busy ? "Adding…" : "Add from Apple Health"} onPress={() => void add()} disabled={busy} />
      </View>
    </Section>
  );
}

/** Any file type: iOS greys out .slopes, .skiz and .fit if we ask for particular ones. */
async function pickFiles(): Promise<ImportFile[]> {
  if (Platform.OS === "web") return pickInBrowser();
  const picked = await File.pickFileAsync({ multipleFiles: true });
  return picked.canceled ? [] : picked.result.map((f) => ({ name: f.name, size: f.size ?? undefined, read: () => f.bytes() }));
}

/** Only for running the app in a browser while testing. */
const pickInBrowser = () =>
  new Promise<ImportFile[]>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.oncancel = () => resolve([]);
    input.onchange = () => resolve([...(input.files ?? [])].map((f) => ({ name: f.name, size: f.size, read: async () => new Uint8Array(await f.arrayBuffer()) })));
    input.click();
  });
