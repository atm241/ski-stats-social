import Ionicons from "@expo/vector-icons/Ionicons";
import { router, Stack } from "expo-router";
import { useEffect } from "react";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import { shortAgo } from "@shared/activityShared";
import type { ApiActivity, ApiActivityItem } from "@shared/apiTypes";
import { Avatar, Button, Loading, useStyles } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { openForecast, openOpenings } from "@/lib/mountains";
import { setIconBadge } from "@/lib/push";
import { useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

/** Friends' new days, comments and kudos on yours, new followers, and snow and rope drops at your favorite mountains. */
export default function ActivityScreen() {
  const { colors: C } = useTheme();
  const { token } = useAuth();
  const s = useStyles();
  const { data, error, loading, reload } = useApi<ApiActivity>("/api/activity");

  const newest = data?.items[0];
  const seenAt = newest?.unread ? newest.at : null;
  useEffect(() => {
    if (!data) return;
    setIconBadge(0);
    if (seenAt) void api("/api/activity", { method: "POST", token, body: JSON.stringify({ seenAt }) }).catch(() => {});
  }, [data, seenAt, token]);

  const settings = (
    <Pressable onPress={() => router.push("/notifications")} hitSlop={10} accessibilityRole="button" accessibilityLabel="Notification settings" style={({ pressed }) => ({ padding: 4, opacity: pressed ? 0.6 : 1 })}>
      <Ionicons name="settings-outline" size={21} color={C.ink} />
    </Pressable>
  );
  return (
    <>
      <Stack.Screen options={{ headerRight: () => settings }} />
      {!data ? (
        <Loading error={error} />
      ) : (
        <FlatList
          style={s.screen}
          contentContainerStyle={{ paddingBottom: 32 }}
          data={data.items}
          keyExtractor={(n) => n.id}
          renderItem={({ item }) => <ActivityRow item={item} />}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={C.accent} />}
          ListEmptyComponent={
            <View style={{ padding: 24, gap: 16 }}>
              <Text style={{ color: C.inkSoft, fontSize: 15, lineHeight: 21 }}>Nothing yet. Friends&apos; new days, and comments and kudos on yours, show up here.</Text>
              <Button title="Find friends" kind="ghost" onPress={() => router.push("/people")} />
            </View>
          }
        />
      )}
    </>
  );
}

function ActivityRow({ item: n }: { item: ApiActivityItem }) {
  const { colors: C } = useTheme();
  const s = useStyles();
  const open = () => (n.mountain ? (n.kind === "opening" ? openOpenings : openForecast)(n.mountain, n.who) : n.dayId ? router.push({ pathname: "/day/[id]", params: { id: n.dayId } }) : router.push({ pathname: "/u/[username]", params: { username: n.user.username } }));
  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={[n.unread ? "New" : null, `${n.who} ${n.action}`, n.detail, shortAgo(n.at)].filter(Boolean).join(", ")}
      style={({ pressed }) => [s.row, { alignItems: "flex-start", backgroundColor: pressed ? C.raised : undefined }]}
    >
      {n.mountain ? (
        <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: C.raised }}>
          <Ionicons name="snow" size={18} color={C.vert} />
        </View>
      ) : (
        <Avatar user={n.user} size={36} />
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: C.ink, fontSize: 15, lineHeight: 20 }}>
          <Text style={{ fontWeight: "600" }}>{n.who}</Text> {n.action}
        </Text>
        {n.detail && (
          <Text style={{ color: C.inkSoft, fontSize: 13, lineHeight: 18, marginTop: 2 }} numberOfLines={2}>
            {n.detail}
          </Text>
        )}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        {n.unread && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.accent }} />}
        <Text style={{ color: C.inkSoft, fontSize: 12, lineHeight: 20, fontVariant: ["tabular-nums"] }}>{shortAgo(n.at)}</Text>
      </View>
    </Pressable>
  );
}
