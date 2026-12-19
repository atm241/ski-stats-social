import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  ensureActiveSession,
  flushSessionCheckpoint,
  getActiveSession,
  setSkiTrackingPaused,
  startSkiTracking,
  stopSkiTracking,
  subscribeMetrics,
  type TrackingMode,
} from "@/lib/backgroundLocation";
import { type LiveMetrics, type LiveState } from "@/lib/recorder";
import { useTheme, type ThemeColors } from "@/lib/theme";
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

const M_TO_FT = 3.28084;
const M_TO_MI = 1609.344;

const stateUi = (C: ThemeColors): Record<LiveState, { label: string; color: string }> => ({
  idle: { label: "READY TO SKI", color: C.inkFaint },
  lift: { label: "ON A LIFT", color: C.lift },
  run: { label: "SKIING A RUN", color: C.good },
});

function computeDistanceMi(fixes: { latitude: number; longitude: number }[]): number {
  if (fixes.length < 2) return 0;
  let totalM = 0;
  const R = 6371000;
  for (let i = 1; i < fixes.length; i++) {
    const a = fixes[i - 1];
    const b = fixes[i];
    const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
    const dLon = ((b.longitude - a.longitude) * Math.PI) / 180;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.latitude * Math.PI) / 180) * Math.cos((b.latitude * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
    const d = 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
    if (d < 500) totalM += d;
  }
  return totalM / M_TO_MI;
}

function fmtClock(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

export default function RecordTab() {
  const { colors: C } = useTheme();
  const s = useMemo(() => makeStyles(C), [C]);
  const STATE_UI = useMemo(() => stateUi(C), [C]);
  const router = useRouter();
  const { token } = useAuth();
  const [recording, setRecording] = useState(() => getActiveSession() !== null);
  const [paused, setPaused] = useState(() => getActiveSession()?.paused ?? false);
  const [trackingMode, setTrackingMode] = useState<TrackingMode | null>(() => getActiveSession()?.mode ?? null);
  const [hasAlways, setHasAlways] = useState(() => getActiveSession()?.hasAlwaysPermission ?? true);
  const [uploading, setUploading] = useState(false);
  const [metrics, setMetrics] = useState<LiveMetrics>(() => getActiveSession()?.recorder.metrics() ?? EMPTY);
  const [distanceMi, setDistanceMi] = useState(() => {
    const active = getActiveSession();
    return active ? computeDistanceMi(active.recorder.getFixes()) : 0;
  });
  const [radarCode, setRadarCode] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const [retrying, setRetrying] = useState(false);

  const radarCodeRef = useRef(radarCode);
  const pausedRef = useRef(paused);
  useEffect(() => {
    radarCodeRef.current = radarCode;
  }, [radarCode]);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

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
  // Also flush the active recording checkpoint when leaving the foreground and restore it if iOS restarted the app.
  useEffect(() => {
    const syncSession = () => {
      void ensureActiveSession().then((sess) => {
        if (!sess) return;
        setRecording(true);
        setTrackingMode(sess.mode);
        setPaused(sess.paused);
        pausedRef.current = sess.paused;
        setHasAlways(sess.hasAlwaysPermission);
        setMetrics(sess.recorder.metrics());
        setDistanceMi(computeDistanceMi(sess.recorder.getFixes()));
      });
    };

    refreshPending();
    syncSession();
    if (token) void retry();
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "background" || st === "inactive") {
        flushSessionCheckpoint();
      } else if (st === "active") {
        refreshPending();
        syncSession();
        if (token) void retry();
      }
    });
    return () => sub.remove();
  }, [token, retry, refreshPending]);

  useEffect(() => {
    if (!recording) return;
    const syncLive = (next?: LiveMetrics) => {
      if (pausedRef.current) return;
      const active = getActiveSession();
      if (next) setMetrics(next);
      else if (active) setMetrics(active.recorder.metrics());
      if (active) setDistanceMi(computeDistanceMi(active.recorder.getFixes()));
    };
    const unsub = subscribeMetrics(syncLive);
    const tick = setInterval(() => syncLive(), 1000);
    // Optional live Crew Radar broadcast every 25s while recording
    const radarTick = setInterval(() => {
      const code = radarCodeRef.current.trim().toUpperCase();
      const coord = getActiveSession()?.recorder.metrics().lastCoord;
      if (!code || !coord || !token) return;
      void api(`/api/radar/${encodeURIComponent(code)}`, {
        method: "POST",
        token,
        body: JSON.stringify({ lat: coord.lat, lon: coord.lon, eleM: coord.eleM, speedMps: coord.speedMps }),
      }).catch(() => {});
    }, 25_000);
    return () => {
      unsub();
      clearInterval(tick);
      clearInterval(radarTick);
    };
  }, [recording, token]);

  async function startRecording() {
    setError(null);
    setMessage(null);
    setPaused(false);
    pausedRef.current = false;
    try {
      const { recorder, mode, hasAlwaysPermission, bgError } = await startSkiTracking((m) => {
        if (!pausedRef.current) {
          setMetrics(m);
          setDistanceMi(computeDistanceMi(recorder.getFixes()));
        }
      });
      setTrackingMode(mode);
      setHasAlways(hasAlwaysPermission);
      setMetrics(recorder.metrics());
      setDistanceMi(computeDistanceMi(recorder.getFixes()));
      setRecording(true);
      if (mode === "background" && !hasAlwaysPermission) {
        setMessage("Pocket GPS active (blue status pill). For extra protection if iOS restarts Gapr mid-day, set Location to 'Always' in iPhone Settings.");
      } else if (mode === "foreground") {
        setMessage(
          `GPS active (foreground only).${bgError ? ` Background start error: ${bgError}.` : ""} For locked-screen recording, set Location to 'Always' in iPhone Settings → Gapr.`,
        );
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start GPS tracking.");
    }
  }

  function togglePause() {
    setPaused((wasPaused) => {
      const next = !wasPaused;
      pausedRef.current = next;
      setSkiTrackingPaused(next);
      if (!next) {
        const active = getActiveSession();
        if (active) {
          setMetrics(active.recorder.metrics());
          setDistanceMi(computeDistanceMi(active.recorder.getFixes()));
        }
      }
      return next;
    });
  }

  async function stopAndUpload() {
    setRecording(false);
    setPaused(false);
    pausedRef.current = false;
    setTrackingMode(null);
    setHasAlways(true);
    const out = await stopSkiTracking();
    if (!out) return;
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
        setMessage(`Uploaded! +${Math.round(saved.verticalM * M_TO_FT).toLocaleString()} ft · ${out.tricks.length} measured IMU tricks`);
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
    const active = getActiveSession();
    if (!active) return;
    const spin = [0, 360, 540, 720][Math.floor(Math.random() * 4)];
    active.recorder.simulateJumpBurst(spin);
    setMetrics(active.recorder.metrics());
    setDistanceMi(computeDistanceMi(active.recorder.getFixes()));
  }

  const eleFt = metrics.lastCoord ? Math.round(metrics.lastCoord.eleM * M_TO_FT) : null;
  const statusLabel = !recording
    ? "READY TO SKI"
    : paused
      ? "PAUSED · GPS READY"
      : trackingMode === "background"
        ? "RECORDING · BG GPS"
        : "RECORDING · GPS LOCK";
  const statusColor = !recording ? C.inkFaint : paused ? C.uphill : C.speed;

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

      {/* Live On-Mountain Glare-Legible HUD */}
      <View style={s.hudCard}>
        {/* Top Live Status Header */}
        <View style={s.rowBetween}>
          <View
            style={[
              s.statusPill,
              recording && !paused
                ? s.statusPillLive
                : paused
                  ? s.statusPillPaused
                  : s.statusPillIdle,
            ]}
          >
            <View style={[s.dot, { backgroundColor: statusColor }]} />
            <Text style={[s.statusPillText, { color: recording ? statusColor : C.inkSoft }]}>{statusLabel}</Text>
          </View>
          <Text style={s.eleReadout}>{eleFt !== null ? `${eleFt.toLocaleString()} ft` : fmtClock(metrics.elapsedS)}</Text>
        </View>

        {/* Active State Context Badge */}
        <View style={s.contextRow}>
          <View style={s.contextPill}>
            <View style={[s.dot, { backgroundColor: recording ? STATE_UI[metrics.state].color : C.inkFaint }]} />
            <Text style={s.contextText}>{recording ? STATE_UI[metrics.state].label : "TAP START ON FIRST CHAIR"}</Text>
          </View>
        </View>

        {/* Giant Glare-Legible Vertical Feet Readout */}
        <View style={s.heroBlock}>
          <Text style={s.heroLabel}>VERTICAL FEET</Text>
          <View style={s.heroValueRow}>
            <Text style={s.vertNum}>{metrics.verticalFt.toLocaleString()}</Text>
            <Text style={s.heroUnit}>ft</Text>
          </View>
        </View>

        <View style={s.hairline} />

        {/* Giant Glare-Legible Current Speed Readout */}
        <View style={s.heroBlock}>
          <Text style={s.heroLabel}>CURRENT SPEED</Text>
          <View style={s.heroValueRow}>
            <Text style={s.speedNum}>{metrics.speedMph}</Text>
            <Text style={s.heroUnit}>mph</Text>
          </View>
        </View>

        {/* Secondary 3-Tile Strip: Runs · Ski Time · Dist */}
        <View style={s.tileStrip}>
          <View style={s.tile}>
            <Text style={s.tileLabel}>RUNS</Text>
            <Text style={s.tileVal}>{metrics.runs}</Text>
          </View>
          <View style={s.tile}>
            <Text style={s.tileLabel}>SKI TIME</Text>
            <Text style={s.tileVal}>{fmtClock(metrics.elapsedS)}</Text>
          </View>
          <View style={s.tile}>
            <Text style={s.tileLabel}>DIST</Text>
            <Text style={s.tileVal}>{distanceMi.toFixed(1)}</Text>
          </View>
        </View>

        {/* Secondary Telemetry Footnote */}
        <Text style={s.subTelemetry}>
          Top {metrics.topSpeedMph} mph · {metrics.carve.maxTurnG.toFixed(1)}G carve · {metrics.points}{" "}
          {trackingMode === "background" ? "BG GPS pts" : "GPS pts"}
        </Text>

        {/* Extra-Large 64px Glove-Friendly Controls */}
        <View style={s.controlsWrap}>
          {!recording ? (
            <Pressable onPress={startRecording} disabled={uploading} style={s.btnStart}>
              <Ionicons name="radio-button-on" size={22} color={C.bg} />
              <Text style={s.btnStartText}>{uploading ? "Uploading…" : "Start Ski Day"}</Text>
            </Pressable>
          ) : (
            <>
              <View style={s.gloveRow}>
                <Pressable onPress={togglePause} style={s.btnPause}>
                  <Ionicons name={paused ? "play" : "pause"} size={24} color={C.ink} />
                  <Text style={s.btnPauseText}>{paused ? "Resume" : "Pause"}</Text>
                </Pressable>
                <Pressable onPress={stopAndUpload} style={s.btnFinish}>
                  <Ionicons name="stop" size={24} color={C.bg} />
                  <Text style={s.btnFinishText}>Finish</Text>
                </Pressable>
              </View>
              <Pressable onPress={onTestJump} style={s.btnTestJump}>
                <Ionicons name="flash" size={15} color={C.accent} />
                <Text style={s.btnTestJumpText}>Test IMU Jump</Text>
              </Pressable>
            </>
          )}
        </View>
      </View>

      {message && <Text style={s.msg}>{message}</Text>}
      {recording && (!hasAlways || trackingMode === "foreground") && (
        <Pressable onPress={() => void Linking.openSettings()} style={s.settingsBtn}>
          <Ionicons name="settings-outline" size={16} color={C.accent} />
          <Text style={s.settingsBtnText}>Open iPhone Settings</Text>
        </Pressable>
      )}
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

const makeStyles = (C: ThemeColors) => StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  body: { padding: 16, gap: 16 },
  hudCard: { backgroundColor: C.surface, borderColor: C.line, borderWidth: 1, borderRadius: 20, padding: 20, gap: 16 },
  card: { backgroundColor: C.surface, borderColor: C.line, borderWidth: 1, borderRadius: 16, padding: 16, gap: 10 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  statusPill: { flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 99, borderWidth: 1 },
  statusPillLive: { backgroundColor: `${C.speed}24`, borderColor: `${C.speed}66` },
  statusPillPaused: { backgroundColor: `${C.uphill}24`, borderColor: `${C.uphill}66` },
  statusPillIdle: { backgroundColor: C.raised, borderColor: C.line },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusPillText: { fontSize: 11, fontWeight: "700", letterSpacing: 0.7 },
  eleReadout: { color: C.inkSoft, fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },
  contextRow: { alignItems: "center" },
  contextPill: { flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: C.raised, borderColor: C.lineStrong, borderWidth: 1, borderRadius: 99, paddingHorizontal: 14, paddingVertical: 6 },
  contextText: { color: C.ink, fontSize: 12, fontWeight: "700", letterSpacing: 0.6 },
  heroBlock: { alignItems: "center", gap: 2, paddingVertical: 4 },
  heroLabel: { color: C.inkSoft, fontSize: 11, fontWeight: "700", letterSpacing: 1.4 },
  heroValueRow: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  vertNum: { color: C.vert, fontSize: 64, fontWeight: "800", fontVariant: ["tabular-nums"], lineHeight: 68, letterSpacing: -1.5 },
  speedNum: { color: C.speed, fontSize: 52, fontWeight: "800", fontVariant: ["tabular-nums"], lineHeight: 56, letterSpacing: -1.2 },
  heroUnit: { color: C.inkSoft, fontSize: 20, fontWeight: "700" },
  hairline: { width: "100%", height: 1, backgroundColor: C.line },
  tileStrip: { flexDirection: "row", gap: 8 },
  tile: { flex: 1, alignItems: "center", gap: 2, backgroundColor: C.raised, borderColor: C.line, borderWidth: 1, borderRadius: 14, paddingVertical: 12, paddingHorizontal: 6 },
  tileLabel: { color: C.inkSoft, fontSize: 10, fontWeight: "700", letterSpacing: 0.8 },
  tileVal: { color: C.ink, fontSize: 22, fontWeight: "800", fontVariant: ["tabular-nums"] },
  subTelemetry: { color: C.inkFaint, fontSize: 12, fontWeight: "600", textAlign: "center", fontVariant: ["tabular-nums"] },
  banner: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: `${C.uphill}1f`, borderColor: C.uphill, borderWidth: 1, borderRadius: 16, padding: 16 },
  bannerTitle: { color: C.ink, fontSize: 15, fontWeight: "700" },
  bannerSub: { color: C.inkSoft, fontSize: 13, marginTop: 2 },
  controlsWrap: { gap: 10 },
  gloveRow: { flexDirection: "row", gap: 12 },
  btnStart: { minHeight: 64, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, backgroundColor: C.accent, borderRadius: 16, paddingHorizontal: 16 },
  btnStartText: { color: C.bg, fontSize: 18, fontWeight: "800" },
  btnPause: { flex: 1, minHeight: 64, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: C.raised, borderColor: C.lineStrong, borderWidth: 1, borderRadius: 16 },
  btnPauseText: { color: C.ink, fontSize: 18, fontWeight: "700" },
  btnFinish: { flex: 1, minHeight: 64, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: C.bad, borderRadius: 16 },
  btnFinishText: { color: C.bg, fontSize: 18, fontWeight: "800" },
  btnTestJump: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderColor: C.line, borderWidth: 1, borderRadius: 12, paddingVertical: 11, backgroundColor: C.raised },
  btnTestJumpText: { color: C.inkSoft, fontSize: 13, fontWeight: "600" },
  settingsBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderColor: `${C.accent}66`, borderWidth: 1, borderRadius: 12, paddingVertical: 11, backgroundColor: `${C.accent}14` },
  settingsBtnText: { color: C.accent, fontSize: 13, fontWeight: "700" },
  label: { color: C.inkFaint, fontSize: 11, fontWeight: "700", letterSpacing: 1 },
  sub: { color: C.inkSoft, fontSize: 13 },
  input: { backgroundColor: C.raised, borderColor: C.line, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: C.ink, fontSize: 15 },
  trickRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: C.raised, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  trickLabel: { color: C.accent, fontSize: 14, fontWeight: "700" },
  trickMeta: { color: C.inkSoft, fontSize: 12, fontVariant: ["tabular-nums"] },
  msg: { color: C.good, backgroundColor: `${C.good}1f`, padding: 12, borderRadius: 12, fontSize: 13 },
  err: { color: C.bad, backgroundColor: `${C.bad}1f`, padding: 12, borderRadius: 12, fontSize: 13 },
});
