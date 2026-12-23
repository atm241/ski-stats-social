import Ionicons from "@expo/vector-icons/Ionicons";
import { Stack } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTheme, type ThemeColors } from "@/lib/theme";

const SHOUTS = ["Hold chair!", "Meet at base", "Drop in!", "Lunch break", "Pow stash!"] as const;

interface RadarMember {
  user: { username: string; displayName: string; color: string };
  statusText: string;
  trailName: string | null;
  progressPct: number | null;
  shout: string | null;
  updatedAt: string;
  isMe: boolean;
}

interface RadarSession {
  id: string;
  code: string;
  mountain: string;
  title: string;
  expiresAt: string;
  members: RadarMember[];
}

export default function RadarScreen() {
  const { colors: C } = useTheme();
  const s = useMemo(() => makeStyles(C), [C]);
  const { token } = useAuth();
  const [session, setSession] = useState<RadarSession | null>(null);
  const [codeInput, setCodeInput] = useState("");
  const [mountain, setMountain] = useState("park-city");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const poll = useCallback(
    async (code: string) => {
      try {
        const res = await api<{ session: RadarSession }>(`/api/radar/${encodeURIComponent(code)}`, { token });
        setSession(res.session);
      } catch {
        // ignore transient poll error
      }
    },
    [token],
  );

  useEffect(() => {
    if (!session) return;
    const id = setInterval(() => void poll(session.code), 5000);
    return () => clearInterval(id);
  }, [session, poll]);

  async function onCreate() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ session: { code: string } }>("/api/radar", {
        method: "POST",
        token,
        body: JSON.stringify({ mountain }),
      });
      await poll(res.session.code);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start radar");
    } finally {
      setBusy(false);
    }
  }

  async function onJoin() {
    const clean = codeInput.trim().toUpperCase();
    if (!clean) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ session: RadarSession }>(`/api/radar/${encodeURIComponent(clean)}`, { token });
      setSession(res.session);
      setCodeInput("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Code not found");
    } finally {
      setBusy(false);
    }
  }

  async function sendShout(shout: string) {
    if (!session) return;
    setBusy(true);
    try {
      const res = await api<{ session: RadarSession }>(`/api/radar/${encodeURIComponent(session.code)}`, {
        method: "POST",
        token,
        body: JSON.stringify({ shout }),
      });
      setSession(res.session);
    } finally {
      setBusy(false);
    }
  }

  async function onLeave() {
    if (!session) return;
    await api(`/api/radar/${encodeURIComponent(session.code)}`, { method: "DELETE", token }).catch(() => {});
    setSession(null);
  }

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.body}>
      <Stack.Screen options={{ title: "Crew Radar", headerStyle: { backgroundColor: C.bg }, headerTintColor: C.ink }} />

      {error && <Text style={s.error}>{error}</Text>}

      {!session ? (
        <>
          <View style={s.card}>
            <Text style={s.title}>Join Crew Radar</Text>
            <Text style={s.sub}>Enter your crew&apos;s 6-character code to see live trail-% progress and 1-tap shouts.</Text>
            <View style={s.row}>
              <TextInput
                value={codeInput}
                onChangeText={(t) => setCodeInput(t.toUpperCase())}
                placeholder="K7M2P9"
                placeholderTextColor={C.inkFaint}
                autoCapitalize="characters"
                maxLength={8}
                style={[s.input, { flex: 1 }]}
              />
              <Pressable onPress={onJoin} disabled={busy || !codeInput.trim()} style={s.btnPrimary}>
                <Text style={s.btnPrimaryText}>Join</Text>
              </Pressable>
            </View>
          </View>

          <View style={s.card}>
            <Text style={s.title}>Start New Session</Text>
            <Text style={s.sub}>Auto-expires after 8 hours. Pick your 3D resort slug:</Text>
            <View style={s.row}>
              {(["park-city", "snowbird-alta", "deer-valley", "vail"] as const).map((slug) => (
                <Pressable key={slug} onPress={() => setMountain(slug)} style={[s.chip, mountain === slug && s.chipActive]}>
                  <Text style={[s.chipText, mountain === slug && { color: C.accent }]}>{slug}</Text>
                </Pressable>
              ))}
            </View>
            <Pressable onPress={onCreate} disabled={busy || !token} style={[s.btnPrimary, { marginTop: 12, alignSelf: "flex-start" }]}>
              <Ionicons name="radio" size={16} color={C.bg} />
              <Text style={s.btnPrimaryText}>Start Crew Radar</Text>
            </Pressable>
          </View>
        </>
      ) : (
        <>
          <View style={s.card}>
            <View style={s.headerRow}>
              <View>
                <Text style={s.title}>{session.title}</Text>
                <Text style={s.sub}>
                  Code: <Text style={{ color: C.ink, fontWeight: "700" }}>{session.code}</Text> · {session.members.length} live
                </Text>
              </View>
              <Pressable onPress={onLeave} style={s.btnGhost}>
                <Text style={{ color: C.bad, fontWeight: "600", fontSize: 13 }}>Turn Off</Text>
              </Pressable>
            </View>
          </View>

          {/* Big glove-friendly 1-tap shout buttons */}
          <View style={s.card}>
            <Text style={s.label}>1-TAP GLOVE PINGS</Text>
            <View style={s.shoutGrid}>
              {SHOUTS.map((sh) => (
                <Pressable key={sh} disabled={busy} onPress={() => void sendShout(sh)} style={s.shoutBtn}>
                  <Text style={s.shoutText}>{sh}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Glanceable live trail-% cards */}
          <View style={{ gap: 10 }}>
            <Text style={s.label}>CREW STATUS</Text>
            {session.members.length === 0 ? (
              <Text style={s.sub}>Tap a glove ping above or start recording to broadcast your trail-% position.</Text>
            ) : (
              session.members.map((m) => (
                <View key={m.user.username} style={s.card}>
                  <View style={s.headerRow}>
                    <Text style={s.memberName}>
                      {m.user.displayName} {m.isMe ? "(You)" : ""}
                    </Text>
                    {m.progressPct !== null && <Text style={s.pct}>{m.progressPct}%</Text>}
                  </View>
                  <Text style={s.statusText}>{m.statusText}</Text>
                  {m.progressPct !== null && (
                    <View style={s.barTrack}>
                      <View style={[s.barFill, { width: `${m.progressPct}%` }]} />
                    </View>
                  )}
                  {m.shout && (
                    <View style={s.shoutBadge}>
                      <Text style={{ color: C.accent, fontWeight: "600", fontSize: 13 }}>“{m.shout}”</Text>
                    </View>
                  )}
                </View>
              ))
            )}
          </View>
        </>
      )}
    </ScrollView>
  );
}

const makeStyles = (C: ThemeColors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  body: { padding: 16, gap: 16 },
  card: { backgroundColor: C.surface, borderColor: C.line, borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 },
  title: { color: C.ink, fontSize: 18, fontWeight: "700" },
  sub: { color: C.inkSoft, fontSize: 13 },
  label: { color: C.inkFaint, fontSize: 11, fontWeight: "700", letterSpacing: 1 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  input: { backgroundColor: C.raised, borderColor: C.line, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: C.ink, fontSize: 15 },
  btnPrimary: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: C.accent, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 11 },
  btnPrimaryText: { color: C.bg, fontWeight: "700", fontSize: 14 },
  btnGhost: { borderColor: C.line, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  chip: { borderColor: C.line, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: C.raised },
  chipActive: { borderColor: C.accent, backgroundColor: `${C.accent}1f` },
  chipText: { color: C.inkSoft, fontSize: 12, fontWeight: "600" },
  shoutGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  shoutBtn: { backgroundColor: C.raised, borderColor: C.lineStrong, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 },
  shoutText: { color: C.ink, fontSize: 14, fontWeight: "600" },
  memberName: { color: C.ink, fontSize: 16, fontWeight: "700" },
  pct: { color: C.accent, fontSize: 15, fontWeight: "700" },
  statusText: { color: C.inkSoft, fontSize: 14 },
  barTrack: { height: 7, borderRadius: 99, backgroundColor: C.raised, overflow: "hidden" },
  barFill: { height: "100%", backgroundColor: C.accent, borderRadius: 99 },
  shoutBadge: { backgroundColor: `${C.accent}1f`, borderColor: `${C.accent}4d`, borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  error: { color: C.bad, backgroundColor: `${C.bad}1f`, padding: 12, borderRadius: 12, fontSize: 13 },
});
