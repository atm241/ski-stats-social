import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import type { ApiLeaderboard, ApiLeaderboardRow } from "@shared/apiTypes";
import { feet } from "@shared/format";
import { Avatar, Loading, useStyles } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { seasonLabel, useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

const METRICS = [
  { key: "vertical", label: "Vertical" },
  { key: "days", label: "Days" },
  { key: "resorts", label: "Resorts" },
  { key: "bestday", label: "Best day" },
  { key: "uphill", label: "Uphill" },
] as const;
type Row = ApiLeaderboardRow;
/** The score for a metric, split so the number can be oversized and the unit small. */
const SCORE: Record<string, (r: Row) => { value: string; unit: string }> = {
  vertical: (r) => ({ value: feet(r.verticalM), unit: "ft" }),
  days: (r) => ({ value: String(r.days), unit: r.days === 1 ? "day" : "days" }),
  resorts: (r) => ({ value: String(r.resorts), unit: r.resorts === 1 ? "resort" : "resorts" }),
  bestday: (r) => ({ value: feet(r.bestDayM), unit: "ft" }),
  uphill: (r) => ({ value: feet(r.uphillM), unit: "ft" }),
};
const valueText = (metric: string, r: Row) => {
  const { value, unit } = SCORE[metric](r);
  return metric === "resorts" ? value : `${value} ${unit}`;
};
const openUser = (row: Row) => router.push({ pathname: "/u/[username]", params: { username: row.user.username } });

function Chip({ active, label, onPress }: { active: boolean; label: string; onPress: () => void }) {
  const { colors: C } = useTheme();
  const s = useStyles();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: active }} style={[s.chip, { backgroundColor: active ? C.hover : "transparent" }]}>
      <Text style={{ color: active ? C.ink : C.inkSoft, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}

export default function LeaderboardScreen() {
  const { me } = useAuth();
  const { colors: C } = useTheme();
  const s = useStyles();
  const [metric, setMetric] = useState("vertical");
  const [scope, setScope] = useState<"public" | "friends">("public");
  const [season, setSeason] = useState<string | null>(null);
  const { data, error, loading, reload } = useApi<ApiLeaderboard>(`/api/leaderboard?metric=${metric}&scope=${scope}${season ? `&season=${season}` : ""}`);

  // The board arrives best-first; the first three (rank ≤ 3) go on the podium, everyone else in rows.
  const podium = data ? data.rows.slice(0, 3).filter((r) => r.rank <= 3) : [];
  const rest = data ? data.rows.slice(podium.length) : [];

  return (
    <View style={s.screen}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8, gap: 4 }}>
        {METRICS.map((m) => (
          <Chip key={m.key} active={m.key === metric} label={m.label} onPress={() => setMetric(m.key)} />
        ))}
      </ScrollView>
      <View style={{ flexDirection: "row", paddingHorizontal: 12, gap: 4, alignItems: "center" }}>
        <Chip active={scope === "public"} label="Public" onPress={() => setScope("public")} />
        {me && <Chip active={scope === "friends"} label="Friends" onPress={() => setScope("friends")} />}
        <View style={{ flex: 1 }} />
        {data?.seasons.map((k) => <Chip key={k} active={k === data.season} label={seasonLabel(k)} onPress={() => setSeason(k)} />)}
      </View>
      {!data ? (
        <Loading error={error} />
      ) : (
        <FlatList
          data={rest}
          keyExtractor={(r) => r.user.username}
          contentContainerStyle={{ paddingBottom: 32 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={C.accent} />}
          renderItem={({ item }) => <BoardRow row={item} metric={metric} isMe={item.user.username === me?.username} />}
          ListHeaderComponent={podium.length > 0 ? <Podium rows={podium} metric={metric} meUsername={me?.username} /> : undefined}
          ListFooterComponent={
            data.mine && !data.rows.some((r) => r.user.username === data.mine!.user.username) ? (
              <>
                <Text style={{ color: C.inkFaint, textAlign: "center", paddingVertical: 4 }}>···</Text>
                <BoardRow row={data.mine} metric={metric} isMe />
              </>
            ) : undefined
          }
          ListEmptyComponent={
            podium.length === 0 ? (
              <Text style={{ color: C.inkSoft, padding: 16 }}>{scope === "friends" ? "No friends here yet. Friends are people you follow who follow you back." : "Nobody on the board this season yet."}</Text>
            ) : undefined
          }
        />
      )}
    </View>
  );
}

/** A featured #1 card, then #2 and #3 side by side. Handles 1–3 skiers. */
function Podium({ rows, metric, meUsername }: { rows: Row[]; metric: string; meUsername?: string }) {
  const [first, ...others] = rows;
  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6, gap: 10 }}>
      <FeaturedCard row={first} metric={metric} isMe={first.user.username === meUsername} />
      {others.length > 0 && (
        <View style={{ flexDirection: "row", gap: 10 }}>
          {others.map((r) => (
            <RunnerUpCard key={r.user.username} row={r} metric={metric} isMe={r.user.username === meUsername} />
          ))}
          {others.length === 1 && <View style={{ flex: 1 }} />}
        </View>
      )}
    </View>
  );
}

const rankLabel = (rank: number) => `#${rank}`;

function FeaturedCard({ row, metric, isMe }: { row: Row; metric: string; isMe: boolean }) {
  const { colors: C } = useTheme();
  const score = SCORE[metric](row);
  return (
    <Pressable
      onPress={() => openUser(row)}
      style={({ pressed }) => ({ backgroundColor: pressed ? C.raised : C.surface, borderRadius: 18, borderWidth: 1.5, borderColor: C.accent, padding: 18, gap: 14 })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Text style={{ color: C.accent, fontSize: 15, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{rankLabel(row.rank)}</Text>
        <Avatar user={row.user} size={40} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: C.ink, fontSize: 16, fontWeight: "700" }} numberOfLines={1}>
            {row.user.displayName}
            {isMe ? "  (you)" : ""}
          </Text>
          <Text style={{ color: C.inkSoft, fontSize: 12, marginTop: 2 }} numberOfLines={1}>
            @{row.user.username}
          </Text>
        </View>
        <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: `${C.uphill}22`, borderWidth: 1, borderColor: `${C.uphill}66` }}>
          <Ionicons name="trophy" size={18} color={C.uphill} />
        </View>
      </View>
      <Text style={{ color: C.vert, fontSize: 44, fontWeight: "800", letterSpacing: -1, fontVariant: ["tabular-nums"] }} numberOfLines={1} adjustsFontSizeToFit>
        {score.value}
        <Text style={{ color: C.inkSoft, fontSize: 16, fontWeight: "700", letterSpacing: 0 }}> {score.unit}</Text>
      </Text>
    </Pressable>
  );
}

function RunnerUpCard({ row, metric, isMe }: { row: Row; metric: string; isMe: boolean }) {
  const { colors: C } = useTheme();
  const score = SCORE[metric](row);
  return (
    <Pressable
      onPress={() => openUser(row)}
      style={({ pressed }) => ({ flex: 1, backgroundColor: pressed || isMe ? C.raised : C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 14, gap: 10 })}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ color: C.inkSoft, fontSize: 13, fontWeight: "800", fontVariant: ["tabular-nums"] }}>{rankLabel(row.rank)}</Text>
        <Avatar user={row.user} size={30} />
      </View>
      <Text style={{ color: C.ink, fontSize: 14, fontWeight: "600" }} numberOfLines={1}>
        {row.user.displayName}
        {isMe ? " (you)" : ""}
      </Text>
      <Text style={{ color: C.ink, fontSize: 22, fontWeight: "800", fontVariant: ["tabular-nums"] }} numberOfLines={1} adjustsFontSizeToFit>
        {score.value}
        <Text style={{ color: C.inkSoft, fontSize: 12, fontWeight: "600" }}> {score.unit}</Text>
      </Text>
    </Pressable>
  );
}

function BoardRow({ row, metric, isMe }: { row: Row; metric: string; isMe: boolean }) {
  const { colors: C } = useTheme();
  const s = useStyles();
  return (
    <Pressable
      onPress={() => openUser(row)}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        marginHorizontal: 16,
        marginTop: 8,
        paddingHorizontal: 14,
        paddingVertical: 12,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: isMe ? `${C.accent}88` : C.line,
        backgroundColor: pressed || isMe ? C.hover : C.raised,
      })}
    >
      <Text style={{ width: 32, color: row.rank <= 3 ? C.accent : C.inkFaint, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{rankLabel(row.rank)}</Text>
      <Avatar user={row.user} size={32} />
      <Text style={[s.title, { flex: 1 }]} numberOfLines={1}>
        {row.user.displayName}
        {isMe ? "  (you)" : ""}
      </Text>
      <Text style={[s.vert, { color: C.ink }]}>{valueText(metric, row)}</Text>
    </Pressable>
  );
}
