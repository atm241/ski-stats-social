import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Share, Text, View } from "react-native";
import type { ApiTripDetail } from "@shared/apiTypes";
import { duration, feet, mph } from "@shared/format";
import { Avatar, Button, Card, DayRow, Loading, Section, Stat, useStyles } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

export default function TripScreen() {
  const { colors: C } = useTheme();
  const s = useStyles();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token } = useAuth();
  const { data, error } = useApi<ApiTripDetail>(`/api/trips/${id}`);
  const [sharing, setSharing] = useState(false);

  if (!data) return <Loading error={error} />;

  const shareTrip = async () => {
    setSharing(true);
    try {
      const res = await api<{ code: string; url: string }>(`/api/trips/${data.id}/share`, { method: "POST", token });
      await Share.share({ message: `Check out my ski trip on Gapr: ${res.url}`, url: res.url });
    } finally {
      setSharing(false);
    }
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 40 }}>
      <Stack.Screen options={{ title: data.title }} />
      <View style={{ paddingHorizontal: 16, paddingTop: 12 }}>
        <Pressable onPress={() => router.push({ pathname: "/u/[username]", params: { username: data.user.username } })} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Avatar user={data.user} size={22} />
          <Text style={{ color: C.inkSoft }}>
            {data.user.displayName} · {data.startDate} to {data.endDate}
          </Text>
        </Pressable>
        {data.notes ? <Text style={{ color: C.inkSoft, marginTop: 8 }}>{data.notes}</Text> : null}
      </View>

      <Card style={{ marginTop: 14, paddingHorizontal: 16, paddingVertical: 8 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          <Stat label="Vertical" value={feet(data.verticalM)} unit="ft" />
          <Stat label="Days" value={String(data.dayCount)} />
          <Stat label="Runs" value={String(data.runCount)} />
          <Stat label="Lifts" value={String(data.lifts)} />
          <Stat label="Top speed" value={mph(data.maxSpeedMps)} unit="mph" />
          <Stat label="Ski time" value={duration(data.skiTimeS * 1000)} />
        </View>
      </Card>

      {data.isMine && (
        <View style={{ paddingHorizontal: 16, marginTop: 12 }}>
          <Button title={sharing ? "Preparing link…" : "Share trip link"} onPress={shareTrip} disabled={sharing} />
        </View>
      )}

      {data.conquest && (
        <Section title={`Trip conquest · ${data.conquest.name}`}>
          <Card style={{ padding: 14, gap: 8 }}>
            <Text style={{ color: C.ink, fontSize: 15, fontWeight: "600", fontVariant: ["tabular-nums"] }}>
              {data.conquest.skied} of {data.conquest.total} runs ({Math.round((data.conquest.skied / Math.max(1, data.conquest.total)) * 100)}%)
            </Text>
            {data.conquest.newlyUnlocked.length > 0 && (
              <Text style={{ color: C.accent, fontSize: 13 }}>{data.conquest.newlyUnlocked.length} new trails unlocked for the first time!</Text>
            )}
            <Text style={{ color: C.inkSoft, fontSize: 12 }}>
              {data.conquest.liftsRidden} of {data.conquest.totalLifts} lifts ridden
            </Text>
          </Card>
        </Section>
      )}

      {data.crew.length > 0 && (
        <Section title="Trip crew">
          <Card>
            {data.crew.map((c) => (
              <Pressable key={c.user.username} onPress={() => router.push({ pathname: "/u/[username]", params: { username: c.user.username } })} style={s.row}>
                <Avatar user={c.user} size={30} />
                <Text style={[s.title, { flex: 1 }]}>{c.user.displayName}</Text>
                <Text style={s.sub}>
                  {c.sharedDays}d · {c.runs} runs
                </Text>
              </Pressable>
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
    </ScrollView>
  );
}
