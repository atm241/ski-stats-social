import { router } from "expo-router";
import type { ReactNode } from "react";
import { Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import type { ApiProfile } from "@shared/apiTypes";
import { feet } from "@shared/format";
import { Avatar, Card, DayRow, Loading, Section, Stat, useStyles } from "@/components/ui";
import { seasonLabel, useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

/** A skier's season, lifetime, runs-skied progress per mountain, and days. */
export function ProfileView({ username, footer }: { username: string; footer?: ReactNode }) {
  const { colors: C } = useTheme();
  const s = useStyles();
  const { data, error, loading, reload } = useApi<ApiProfile>(`/api/users/${encodeURIComponent(username)}`);
  if (!data) return <Loading error={error} />;
  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={C.accent} />}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14, padding: 16 }}>
        <Avatar user={data.user} size={56} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.ink, fontSize: 24, fontWeight: "600" }}>{data.user.displayName}</Text>
          <Text style={{ color: C.inkSoft, fontSize: 13, marginTop: 2 }}>
            @{data.user.username} · {data.followers} followers · {data.followingCount} following
          </Text>
          {data.kit && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 }}>
              <Text style={{ color: C.inkSoft, fontSize: 11, fontWeight: "600" }}>
                {data.kit.style === "snowboard" ? `Board (${data.kit.stance})` : "Skier"} · {data.kit.headgear}
              </Text>
              {[data.kit.jacket, data.kit.pants, data.kit.headgearColor, data.kit.goggles, data.kit.boardBase].map((hex, idx) => (
                <View key={idx} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: hex, borderWidth: 0.5, borderColor: "rgba(255,255,255,0.25)" }} />
              ))}
            </View>
          )}
        </View>
      </View>

      <Card style={{ paddingHorizontal: 16, paddingVertical: 6 }}>
        <Text style={{ color: C.inkFaint, fontSize: 10, letterSpacing: 1, marginTop: 8 }}>{seasonLabel(data.season.key)} SEASON</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          <Stat label="Vertical" value={feet(data.season.verticalM)} unit="ft" />
          <Stat label="Days" value={String(data.season.days)} />
          <Stat label="Resorts" value={String(data.season.resorts)} />
        </View>
        <Text style={{ color: C.inkSoft, fontSize: 12, paddingBottom: 10 }}>
          Lifetime {feet(data.lifetime.verticalM)} ft over {data.lifetime.days} days
        </Text>
      </Card>

      {data.trips.length > 0 && (
        <Section title="Trip chapters" right={<Text style={{ color: C.inkFaint, fontSize: 12 }}>{data.trips.length}</Text>}>
          <Card>
            {data.trips.slice(0, 6).map((tr) => (
              <Pressable key={tr.id} onPress={() => router.push({ pathname: "/trip/[id]", params: { id: tr.id } })} style={s.row}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.title} numberOfLines={1}>
                    {tr.title}
                  </Text>
                  <Text style={s.sub}>
                    {tr.dayCount} {tr.dayCount === 1 ? "day" : "days"} · {tr.runCount} runs
                  </Text>
                </View>
                <Text style={{ color: C.vert, fontWeight: "600", fontVariant: ["tabular-nums"] }}>+{feet(tr.verticalM)} ft</Text>
              </Pressable>
            ))}
          </Card>
        </Section>
      )}

      {data.completions.length > 0 && (
        <Section title="Runs skied" right={<Text style={{ color: C.inkFaint, fontSize: 12 }}>all seasons</Text>}>
          <Card>
            {data.completions.map((c) => (
              <View key={c.slug} style={{ paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: C.line }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 6 }}>
                  <Text style={{ color: C.ink, fontSize: 14 }}>{c.name}</Text>
                  <Text style={{ color: C.inkSoft, fontSize: 13, fontVariant: ["tabular-nums"] }}>
                    {c.skied} of {c.total} · {Math.round((c.skied / c.total) * 100)}%
                  </Text>
                </View>
                <View style={{ height: 5, borderRadius: 3, backgroundColor: C.hover, overflow: "hidden" }}>
                  <View style={{ width: `${(c.skied / c.total) * 100}%`, height: "100%", backgroundColor: C.accent, borderRadius: 3 }} />
                </View>
              </View>
            ))}
          </Card>
        </Section>
      )}

      <Section title="Days" right={<Text style={{ color: C.inkFaint, fontSize: 12 }}>{data.days.length}</Text>}>
        <View style={{ borderTopWidth: 0.5, borderTopColor: C.line }}>
          {data.days.map((d) => (
            <DayRow key={d.id} day={d} showUser={false} />
          ))}
        </View>
      </Section>
      {footer}
    </ScrollView>
  );
}
