import Ionicons from "@expo/vector-icons/Ionicons";
import { router, Tabs, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import type { ApiDaySummary, ApiFeed, ApiFeedDay } from "@shared/apiTypes";
import { feet, miles, prettyDate } from "@shared/format";
import { ActivityBell } from "@/components/ActivityBell";
import { DayPhoto } from "@/components/DayPhoto";
import { KudosButton } from "@/components/KudosButton";
import { NotifyCard } from "@/components/NotifyCard";
import { Avatar, Loading, useStyles } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { setIconBadge } from "@/lib/push";
import { useApi } from "@/lib/useApi";
import { useTheme, type ThemeColors } from "@/lib/theme";

const MPH_PER_MPS = 2.236936;

const FILTERS = ["All", "Resort", "Backcountry"] as const;
type Filter = (typeof FILTERS)[number];

const isBackcountry = (d: ApiDaySummary) => d.kind !== "resort";
const MATCH: Record<Filter, (d: ApiDaySummary) => boolean> = {
  All: () => true,
  Resort: (d) => d.kind !== "backcountry",
  Backcountry: isBackcountry,
};

/** Your days and the people you follow; everyone's while you follow nobody yet. */
export default function FeedScreen() {
  const { colors: C } = useTheme();
  const s = useStyles();
  const [filter, setFilter] = useState<Filter>("All");
  const { data, error, loading, reload, refresh } = useApi<ApiFeed>("/api/feed");
  const days = useMemo(() => (data ? data.days.filter(MATCH[filter]) : []), [data, filter]);

  // back from a day: show the kudos, comments and photos just added there
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (opened.current) refresh();
      opened.current = true;
    }, [refresh]),
  );

  const unread = data?.unread;
  useEffect(() => {
    if (unread !== undefined) setIconBadge(unread);
  }, [unread]);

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
          <Tabs.Screen options={{ headerRight: unread === undefined ? undefined : () => <ActivityBell unread={unread} /> }} />
          <Text style={{ color: C.inkSoft, fontSize: 13, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 }}>
            {data.me ? `Signed in as ${data.me.displayName}` : "Recent days from everyone. Sign in on the You tab to see your crew."}
          </Text>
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
          {data.offerPush && <NotifyCard />}
        </View>
      }
      ListEmptyComponent={<Text style={{ color: C.inkSoft, padding: 16 }}>{filter === "All" ? "No days yet." : `No ${filter.toLowerCase()} days in your feed yet.`}</Text>}
    />
  );
}

function badgeFor(day: ApiDaySummary, C: ThemeColors) {
  if (isBackcountry(day)) return { label: "Backcountry", color: C.uphill };
  return { label: "Resort", color: C.accent };
}

/** Stitch "Alpine Hero Card": who/where/when, a big vert callout, top speed, and a 3-stat strip. */
function HeroCard({ day }: { day: ApiFeedDay }) {
  const { colors: C } = useTheme();
  const st = useMemo(() => cardStyles(C), [C]);
  const badge = badgeFor(day, C);
  const topMph = (day.maxSpeedMps * MPH_PER_MPS).toFixed(1);
  const showUphill = isBackcountry(day) && day.uphillM > 0;
  const caption = day.caption?.trim();
  const photos = day.photos ?? [];
  const comments = day.commentCount ?? 0;
  const { kudos } = day;
  const { me } = useAuth();
  const showKudos = kudos && (kudos.canLike || kudos.count > 0 || !me);
  const open = () => router.push({ pathname: "/day/[id]", params: { id: day.id } });

  // the footer's buttons sit beside the tappable card, not inside it, so VoiceOver can reach them
  return (
    <View style={st.card}>
      <Pressable onPress={open} style={({ pressed }) => [st.body, pressed && { backgroundColor: C.raised }]}>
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

        {photos.length > 0 && (
          <View style={{ marginTop: 14 }}>
            <DayPhoto photo={photos[0]} style={{ aspectRatio: 1.5, borderRadius: 12 }} />
            {photos.length > 1 && (
              <View style={st.more}>
                <Ionicons name="images" size={12} color="#fff" />
                <Text style={st.moreText}>{photos.length}</Text>
              </View>
            )}
          </View>
        )}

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
          <Text style={st.caption} numberOfLines={3}>
            {caption}
          </Text>
        ) : null}
        {day.flagged && <Text style={[st.meta, { color: C.bad, marginTop: 8 }]}>Flagged for review</Text>}
      </Pressable>
      {(showKudos || comments > 0) && (
        <View style={st.footer}>
          {showKudos && <KudosButton dayId={day.id} kudos={kudos} />}
          {comments > 0 && (
            <Pressable onPress={open} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${comments} ${comments === 1 ? "comment" : "comments"}`} style={st.comments}>
              <Ionicons name="chatbubble-outline" size={15} color={C.inkSoft} />
              <Text style={st.commentsText}>{comments}</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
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
    card: { backgroundColor: C.surface, borderRadius: 18, borderWidth: 1, borderColor: C.line, marginHorizontal: 16, marginBottom: 14, overflow: "hidden" },
    body: { padding: 16 },
    footer: { flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal: 16, paddingBottom: 14 },
    comments: { flexDirection: "row", alignItems: "center", gap: 6 },
    commentsText: { color: C.inkSoft, fontSize: 13, fontWeight: "600", fontVariant: ["tabular-nums"] },
    more: { position: "absolute", top: 8, right: 8, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: 99, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: "rgba(0,0,0,0.6)" },
    moreText: { color: "#fff", fontSize: 12, fontWeight: "700" },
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
    caption: { color: C.ink, fontSize: 15, lineHeight: 20, marginTop: 12 },
  });
