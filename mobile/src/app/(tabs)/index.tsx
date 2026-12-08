import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import type { ApiDaySummary, ApiFeed } from "@shared/apiTypes";
import { feet, miles, prettyDate } from "@shared/format";
import { Avatar, Loading, useStyles } from "@/components/ui";
import { useApi } from "@/lib/useApi";
import { useTheme, type ThemeColors } from "@/lib/theme";

/** A day counts as "Big Vert" at 10,000 ft or more. */
const BIG_VERT_M = 3048;
const MPH_PER_MPS = 2.236936;

const FILTERS = ["All", "Resort", "Backcountry", "Big Vert"] as const;
type Filter = (typeof FILTERS)[number];

const isBigVert = (d: ApiDaySummary) => d.verticalM >= BIG_VERT_M;
const isBackcountry = (d: ApiDaySummary) => d.kind !== "resort";
const MATCH: Record<Filter, (d: ApiDaySummary) => boolean> = {
  All: () => true,
  Resort: (d) => d.kind !== "backcountry",
  Backcountry: isBackcountry,
  "Big Vert": isBigVert,
};

/** Your days and the people you follow; everyone's while you follow nobody yet. */
export default function FeedScreen() {
  const { colors: C } = useTheme();
  const s = useStyles();
  const [filter, setFilter] = useState<Filter>("All");
  const { data, error, loading, reload } = useApi<ApiFeed>("/api/feed");
  const days = useMemo(() => (data ? data.days.filter(MATCH[filter]) : []), [data, filter]);

  if (!data) return <Loading error={error} />;
  return (
    <FlatList
      style={s.screen}
      contentContainerStyle={{ paddingBottom: 32 }}
      data={days}
      keyExtractor={(d) => d.id}
      renderItem={({ item }) => <HeroCard day={item} />}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={C.accent} />}
      ListHeaderComponent={
        <View>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 }}>
            <Text style={{ color: C.inkSoft, fontSize: 13, flex: 1 }}>
              {data.me ? `Signed in as ${data.me.displayName}` : "Recent days from everyone. Sign in on the You tab to see your crew."}
            </Text>
            <Pressable
              onPress={() => router.push("/radar")}
              style={{ flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 99, borderWidth: 1, borderColor: C.lineStrong, backgroundColor: C.surface, paddingHorizontal: 10, paddingVertical: 6 }}
            >
              <Ionicons name="radio" size={13} color={C.good} />
              <Text style={{ color: C.ink, fontSize: 12, fontWeight: "600" }}>Radar</Text>
            </Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 12, gap: 8 }}>
            {FILTERS.map((f) => {
              const active = f === filter;
              return (
                <Pressable
                  key={f}
                  onPress={() => setFilter(f)}
                  style={{ borderRadius: 99, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 7, borderColor: active ? C.accent : C.line, backgroundColor: active ? `${C.accent}22` : C.surface }}
                >
                  <Text style={{ color: active ? C.accent : C.inkSoft, fontSize: 13, fontWeight: "600" }}>{f}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      }
      ListEmptyComponent={<Text style={{ color: C.inkSoft, padding: 16 }}>{filter === "All" ? "No days yet." : `No ${filter.toLowerCase()} days in your feed yet.`}</Text>}
    />
  );
}

function badgeFor(day: ApiDaySummary, C: ThemeColors) {
  if (isBigVert(day)) return { label: "Big Vert", color: C.speed };
  if (isBackcountry(day)) return { label: "Backcountry", color: C.uphill };
  return { label: "Resort", color: C.accent };
}

/** Stitch "Alpine Hero Card": who/where/when, a big vert callout, top speed, and a 3-stat strip. */
function HeroCard({ day }: { day: ApiDaySummary }) {
  const { colors: C } = useTheme();
  const st = useMemo(() => cardStyles(C), [C]);
  const badge = badgeFor(day, C);
  const topMph = (day.maxSpeedMps * MPH_PER_MPS).toFixed(1);
  const showUphill = isBackcountry(day) && day.uphillM > 0;
  // The feed API may include the owner's 1-line caption; render it only when present.
  const caption = (day as ApiDaySummary & { caption?: string | null }).caption?.trim();

  return (
    <Pressable onPress={() => router.push({ pathname: "/day/[id]", params: { id: day.id } })} style={({ pressed }) => [st.card, pressed && { backgroundColor: C.raised }]}>
      <View style={st.header}>
        <Avatar user={day.user} size={36} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={st.name} numberOfLines={1}>
            {day.user.displayName}
          </Text>
          <Text style={st.meta} numberOfLines={1}>
            {day.resortName ?? "Backcountry"} · {prettyDate(day.localDate, { weekday: "short", month: "short", day: "numeric" })}
          </Text>
        </View>
        <View style={[st.badge, { borderColor: `${badge.color}66`, backgroundColor: `${badge.color}1f` }]}>
          <Text style={[st.badgeText, { color: badge.color }]}>{badge.label.toUpperCase()}</Text>
        </View>
      </View>

      <View style={st.band}>
        <View style={{ flex: 1 }}>
          <Text style={st.bandLabel}>VERTICAL</Text>
          <Text style={st.vert} numberOfLines={1} adjustsFontSizeToFit>
            +{feet(day.verticalM)}
            <Text style={st.vertUnit}> ft</Text>
          </Text>
        </View>
        <View style={[st.speedPill, { borderColor: `${C.speed}66`, backgroundColor: `${C.speed}1a` }]}>
          <Ionicons name="speedometer" size={12} color={C.speed} />
          <Text style={[st.speedText, { color: C.speed }]}>{topMph} mph</Text>
        </View>
      </View>

      <View style={st.strip}>
        <StripStat label="Runs" value={String(day.runCount)} st={st} />
        <View style={st.divider} />
        <StripStat label="Max mph" value={topMph} st={st} />
        <View style={st.divider} />
        {showUphill ? <StripStat label="Uphill" value={`${feet(day.uphillM)} ft`} st={st} /> : <StripStat label="Dist" value={`${miles(day.distanceM)} mi`} st={st} />}
      </View>

      {caption ? (
        <Text style={st.caption} numberOfLines={1}>
          “{caption}”
        </Text>
      ) : null}
      {day.flagged && <Text style={[st.meta, { color: C.bad, marginTop: 8 }]}>Flagged for review</Text>}
    </Pressable>
  );
}

function StripStat({ label, value, st }: { label: string; value: string; st: ReturnType<typeof cardStyles> }) {
  return (
    <View style={{ flex: 1, alignItems: "center" }}>
      <Text style={st.stripValue} numberOfLines={1}>
        {value}
      </Text>
      <Text style={st.stripLabel}>{label.toUpperCase()}</Text>
    </View>
  );
}

const cardStyles = (C: ThemeColors) =>
  StyleSheet.create({
    card: { backgroundColor: C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.line, marginHorizontal: 16, marginBottom: 14, padding: 16 },
    header: { flexDirection: "row", alignItems: "center", gap: 10 },
    name: { color: C.ink, fontSize: 15, fontWeight: "600" },
    meta: { color: C.inkSoft, fontSize: 12, marginTop: 2 },
    badge: { borderWidth: 1, borderRadius: 99, paddingHorizontal: 9, paddingVertical: 4 },
    badgeText: { fontSize: 10, fontWeight: "700", letterSpacing: 0.8 },
    band: { flexDirection: "row", alignItems: "flex-end", gap: 10, marginTop: 16 },
    bandLabel: { color: C.inkFaint, fontSize: 10, fontWeight: "700", letterSpacing: 1.2, marginBottom: 2 },
    vert: { color: C.vert, fontSize: 40, fontWeight: "800", letterSpacing: -1, fontVariant: ["tabular-nums"] },
    vertUnit: { color: C.inkSoft, fontSize: 16, fontWeight: "700", letterSpacing: 0 },
    speedPill: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 5, marginBottom: 8 },
    speedText: { fontSize: 13, fontWeight: "700", fontVariant: ["tabular-nums"] },
    strip: { flexDirection: "row", alignItems: "center", marginTop: 14, paddingVertical: 10, borderRadius: 12, backgroundColor: C.raised, borderWidth: 1, borderColor: C.line },
    divider: { width: 1, alignSelf: "stretch", backgroundColor: C.line },
    stripValue: { color: C.ink, fontSize: 17, fontWeight: "700", fontVariant: ["tabular-nums"] },
    stripLabel: { color: C.inkFaint, fontSize: 9, fontWeight: "700", letterSpacing: 1, marginTop: 2 },
    caption: { color: C.inkSoft, fontSize: 13, fontStyle: "italic", marginTop: 12 },
  });
