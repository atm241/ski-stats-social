import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { createSkiRecorder, type LiveMetrics, type LiveState } from "@/lib/recorder";
import { C } from "@/lib/theme";
import { enqueue, flushQueue, listPending } from "@/lib/uploadQueue";

const EMPTY: LiveMetrics = {
  elapsedS: 0,
  points: 0,
  verticalFt: 0,
  speedMph: 0,
  topSpeedMph: 0,
  state: "idle",
  runs: 0,
  lastCoord: null,
  tricks: [],
  carve: { maxTurnG: 1.0, carveScore: 0 },
};

const STATE_UI: Record<LiveState, { label: string; color: string }> = {
  idle: { label: "READY TO SKI", color: C.inkFaint },
  lift: { label: "ON A LIFT", color: C.lift },
  run: { label: "SKIING A RUN", color: C.good },
};

function fmtClock(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

export default function RecordTab() {
  const router = useRouter();
  const { token } = useAuth();
  const [recording, setRecording] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [metrics, setMetrics] = useState<LiveMetrics>(EMPTY);
  const [radarCode, setRadarCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [retrying, setRetrying] = useState(false);

  const recRef = useRef<ReturnType<typeof createSkiRecorder> | null>(null);
  const watchRef = useRef<number | null>(null);
  const radarCodeRef = useRef(radarCode);
  useEffect(() => {
    radarCodeRef.current = radarCode;
  }, [radarCode]);

  const refreshPending = useCallback(() => setPending(listPending().length), []);

  /** Drains the on-disk queue once signal is back. Returns the server's response for navigation. */
  const retry = useCallback(async () => {
    if (!token) return null;
    setRetrying(true);
    try {
      const res = await flushQueue(token);
      setPending(res.remaining);
      if (res.lastError && res.uploaded === 0) setError(res.lastError);
      return res;
    } finally {
      setRetrying(false);
    }
  }, [token]);

  // Retry automatically whenever the tab opens and whenever the app comes back to the foreground —
  // the moments cell service is most likely to have returned after a day of dropouts.
  useEffect(() => {
    refreshPending();
    if (token) void retry();
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") {
        refreshPending();
        if (token) void retry();
      }
    });
    return () => sub.remove();
  }, [token, retry, refreshPending]);

  useEffect(() => {
    if (!recording) return;
    const tick = setInterval(() => {
      if (recRef.current) setMetrics(recRef.current.metrics());
    }, 1000);
    // Optional live Crew Radar broadcast every 25s while recording
    const radarTick = setInterval(() => {
      const code = radarCodeRef.current.trim().toUpperCase();
      const coord = recRef.current?.metrics().lastCoord;
      if (!code || !coord || !token) return;
      void api(`/api/radar/${encodeURIComponent(code)}`, {
        method: "POST",
        token,
        body: JSON.stringify({ lat: coord.lat, lon: coord.lon, eleM: coord.eleM, speedMps: coord.speedMps }),
      }).catch(() => {});
    }, 25_000);
    return () => {
      clearInterval(tick);
      clearInterval(radarTick);
    };
  }, [recording, token]);

  function startRecording() {
    setError(null);
    setMessage(null);
    const rec = createSkiRecorder();
    recRef.current = rec;
    setMetrics(rec.metrics());
    setRecording(true);

    const geo = globalThis.navigator?.geolocation;
    if (geo) {
      watchRef.current = geo.watchPosition(
        (pos) => {
          rec.pushGps({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            altitude: pos.coords.altitude ?? 0,
            speed: pos.coords.speed ?? -1,
            course: pos.coords.heading ?? -1,
            horizontalAccuracy: pos.coords.accuracy ?? 10,
            verticalAccuracy: pos.coords.altitudeAccuracy ?? 10,
            date: new Date(pos.timestamp),
          });
          setMetrics(rec.metrics());
        },
        () => {
          setError("GPS permission unavailable — you can still test IMU jump detection below.");
        },
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 10_000 },
      );
    }
  }

  async function stopAndUpload() {
    if (watchRef.current !== null) {
      globalThis.navigator?.geolocation?.clearWatch(watchRef.current);
      watchRef.current = null;
    }
    setRecording(false);
    const rec = recRef.current;
    if (!rec) return;
    const out = rec.finalize();
    if (out.count < 2) {
      setMessage("Recording stopped (not enough GPS fixes to upload yet).");
      return;
    }
    if (!token) {
      // Still safe: the day is held on disk and uploads once you sign in and tap Retry.
      enqueue({ source: "recorder", files: [{ name: out.fileName, gpx: out.gpx, tricks: out.tricks }] }, out.fileName);
      refreshPending();
      setError("Saved on your phone. Sign in on the You tab to upload it.");
      return;
    }
    // Persist to disk BEFORE touching the network, so a dropped connection can never lose the day.
    enqueue({ source: "recorder", files: [{ name: out.fileName, gpx: out.gpx, tricks: out.tricks }] }, out.fileName);
    refreshPending();
    setUploading(true);
    setError(null);
    try {
      const res = await retry();
      const saved = res?.saved[0];
      if (saved) {
        setMessage(`Uploaded! +${Math.round(saved.verticalM * 3.28084).toLocaleString()} ft · ${out.tricks.length} measured IMU tricks`);
        router.push(`/day/${saved.id}`);
      } else if (res && res.remaining > 0) {
        setMessage("No signal — your ski day is saved and will upload automatically. Tap Retry anytime.");
      } else {
        setMessage(res?.notes.join(" · ") || "Uploaded.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  function onTestJump() {
    if (!recRef.current) return;
    const spin = [0, 360, 540, 720][Math.floor(Math.random() * 4)];
    recRef.current.simulateJumpBurst(spin);
    setMetrics(recRef.current.metrics());
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.body}>
      {/* Offline queue: recorded days waiting on mountain signal */}
      {pending > 0 && (
        <Pressable onPress={() => void retry()} disabled={retrying || !token} style={s.banner}>
          <Ionicons name="cloud-offline" size={20} color={C.uphill} />
          <View style={{ flex: 1 }}>
            <Text style={s.bannerTitle}>
              {pending} ski day{pending === 1 ? "" : "s"} waiting to upload
            </Text>
            <Text style={s.bannerSub}>{retrying ? "Retrying…" : "Saved on your phone. Tap to retry now."}</Text>
          </View>
          {!retrying && <Ionicons name="refresh" size={20} color={C.uphill} />}
        </Pressable>
      )}

      {/* Live On-Mountain HUD */}
      <View style={s.hudCard}>
        <View style={s.rowBetween}>
          <View style={s.pill}>
            <View style={[s.dot, { backgroundColor: recording ? STATE_UI[metrics.state].color : C.inkFaint }]} />
            <Text style={s.pillText}>{recording ? STATE_UI[metrics.state].label : "READY TO SKI"}</Text>
          </View>
          <Text style={s.clock}>{fmtClock(metrics.elapsedS)}</Text>
        </View>

        <View style={s.bigStat}>
          <Text style={s.bigNum}>{metrics.verticalFt.toLocaleString()}</Text>
          <Text style={s.bigUnit}>VERTICAL FT</Text>
        </View>

        <View style={s.statGrid}>
          <View style={s.statCell}>
            <Text style={s.statVal}>{metrics.topSpeedMph}</Text>
            <Text style={s.statLabel}>TOP MPH</Text>
          </View>
          <View style={s.statCell}>
            <Text style={s.statVal}>{metrics.runs}</Text>
            <Text style={s.statLabel}>RUNS</Text>
          </View>
          <View style={s.statCell}>
            <Text style={s.statVal}>{metrics.speedMph}</Text>
            <Text style={s.statLabel}>MPH NOW</Text>
          </View>
        </View>

        <View style={s.statRowSmall}>
          <View style={s.statCell}>
            <Text style={[s.statValSmall, { color: C.good }]}>{metrics.tricks.length}</Text>
            <Text style={s.statLabel}>IMU TRICKS</Text>
          </View>
          <View style={s.statCell}>
            <Text style={s.statValSmall}>{metrics.carve.maxTurnG.toFixed(1)}G</Text>
            <Text style={s.statLabel}>CARVE PEAK</Text>
          </View>
        </View>

        <View style={s.actions}>
          {!recording ? (
            <Pressable onPress={startRecording} disabled={uploading} style={s.btnRecord}>
              <Ionicons name="radio-button-on" size={18} color={C.bg} />
              <Text style={s.btnRecordText}>{uploading ? "Uploading…" : "Start Ski Day"}</Text>
            </Pressable>
          ) : (
            <>
              <Pressable onPress={stopAndUpload} style={[s.btnRecord, { backgroundColor: C.bad }]}>
                <Ionicons name="stop" size={18} color="#fff" />
                <Text style={[s.btnRecordText, { color: "#fff" }]}>Finish &amp; Upload</Text>
              </Pressable>
              <Pressable onPress={onTestJump} style={s.btnGhost}>
                <Ionicons name="flash" size={15} color={C.accent} />
                <Text style={s.btnGhostText}>Test IMU Jump</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>

      {message && <Text style={s.msg}>{message}</Text>}
      {error && <Text style={s.err}>{error}</Text>}

      {/* Measured IMU Tricks Feed */}
      {metrics.tricks.length > 0 && (
        <View style={s.card}>
          <Text style={s.label}>MEASURED IMU TRICKS (ATTACHED TO 3D REPLAY)</Text>
          {metrics.tricks.map((tr, idx) => (
            <View key={`${tr.tSec}-${idx}`} style={s.trickRow}>
              <Text style={s.trickLabel}>{tr.label}</Text>
              <Text style={s.trickMeta}>
                {tr.airHeightM.toFixed(1)}m · {tr.landingG.toFixed(1)}G
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Optional Crew Radar Sync */}
      <View style={s.card}>
        <View style={s.rowBetween}>
          <Text style={s.label}>SEMANTIC CREW RADAR</Text>
          <Pressable onPress={() => router.push("/radar")}>
            <Text style={{ color: C.accent, fontSize: 13, fontWeight: "600" }}>Open Radar →</Text>
          </Pressable>
        </View>
        <Text style={s.sub}>Optional: enter a Crew Code to broadcast your trail-% &amp; lift ETA every 25s while recording.</Text>
        <TextInput
          value={radarCode}
          onChangeText={(t) => setRadarCode(t.toUpperCase())}
          placeholder="Crew code (e.g. K7M2P9)"
          placeholderTextColor={C.inkFaint}
          autoCapitalize="characters"
          maxLength={8}
          style={s.input}
        />
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  body: { padding: 16, gap: 16 },
  hudCard: { backgroundColor: C.surface, borderColor: C.line, borderWidth: 1, borderRadius: 20, padding: 20, gap: 18 },
  card: { backgroundColor: C.surface, borderColor: C.line, borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: C.raised, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { color: C.inkSoft, fontSize: 11, fontWeight: "700", letterSpacing: 0.8 },
  clock: { color: C.ink, fontSize: 24, fontWeight: "800", fontVariant: ["tabular-nums"] },
  bigStat: { alignItems: "center", paddingVertical: 8 },
  bigNum: { color: C.vert, fontSize: 68, fontWeight: "800", fontVariant: ["tabular-nums"], lineHeight: 72 },
  bigUnit: { color: C.inkFaint, fontSize: 12, fontWeight: "700", letterSpacing: 1.6 },
  statGrid: { flexDirection: "row", justifyContent: "space-between", borderTopColor: C.line, borderTopWidth: 1, paddingTop: 16 },
  statRowSmall: { flexDirection: "row", justifyContent: "center", gap: 48 },
  statCell: { alignItems: "center", flex: 1 },
  statVal: { color: C.ink, fontSize: 32, fontWeight: "800", fontVariant: ["tabular-nums"] },
  statValSmall: { color: C.ink, fontSize: 18, fontWeight: "700", fontVariant: ["tabular-nums"] },
  statLabel: { color: C.inkFaint, fontSize: 11, fontWeight: "700", marginTop: 2, letterSpacing: 0.5 },
  banner: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "rgba(251,191,36,0.12)", borderColor: C.uphill, borderWidth: 1, borderRadius: 16, padding: 16 },
  bannerTitle: { color: C.ink, fontSize: 15, fontWeight: "700" },
  bannerSub: { color: C.inkSoft, fontSize: 13, marginTop: 2 },
  actions: { flexDirection: "row", gap: 10, justifyContent: "center" },
  btnRecord: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: C.accent, borderRadius: 14, paddingVertical: 18 },
  btnRecordText: { color: C.bg, fontSize: 16, fontWeight: "700" },
  btnGhost: { flexDirection: "row", alignItems: "center", gap: 6, borderColor: C.lineStrong, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 18, backgroundColor: C.raised },
  btnGhostText: { color: C.ink, fontSize: 13, fontWeight: "600" },
  label: { color: C.inkFaint, fontSize: 11, fontWeight: "700", letterSpacing: 1 },
  sub: { color: C.inkSoft, fontSize: 13 },
  input: { backgroundColor: C.raised, borderColor: C.line, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: C.ink, fontSize: 15 },
  trickRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: C.raised, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  trickLabel: { color: C.accent, fontSize: 14, fontWeight: "700" },
  trickMeta: { color: C.inkSoft, fontSize: 12, fontVariant: ["tabular-nums"] },
  msg: { color: C.good, backgroundColor: "rgba(52,211,153,0.12)", padding: 12, borderRadius: 12, fontSize: 13 },
  err: { color: C.bad, backgroundColor: "rgba(248,113,113,0.12)", padding: 12, borderRadius: 12, fontSize: 13 },
});
