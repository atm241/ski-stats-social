import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import type { ApiBlocked } from "@shared/apiTypes";
import { Avatar, Card, Loading, useStyles } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

/** The people you blocked, and undoing it. */
export default function BlockedScreen() {
  const { token } = useAuth();
  const { colors: C } = useTheme();
  const s = useStyles();
  const { data, error, reload } = useApi<ApiBlocked>("/api/safety/block");
  if (!data) return <Loading error={error} />;
  const unblock = (username: string) =>
    api("/api/safety/block", { method: "DELETE", token, body: JSON.stringify({ username }) })
      .then(reload)
      .catch((e: unknown) => Alert.alert("Couldn't unblock them", e instanceof Error ? e.message : String(e)));
  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 40 }}>
      <Text style={{ color: C.inkSoft, fontSize: 13, padding: 16 }}>
        {data.blocked.length ? "You and these people don't see each other anywhere on Gapr." : "You haven't blocked anyone. You can block someone from their profile."}
      </Text>
      {data.blocked.length > 0 && (
        <Card>
          {data.blocked.map((u) => (
            <View key={u.username} style={s.row}>
              <Avatar user={u} size={34} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.title} numberOfLines={1}>
                  {u.displayName}
                </Text>
                <Text style={s.sub} numberOfLines={1}>
                  @{u.username}
                </Text>
              </View>
              <Pressable onPress={() => void unblock(u.username)} accessibilityRole="button" style={[s.chip, { backgroundColor: C.raised, borderWidth: 1, borderColor: C.lineStrong }]}>
                <Text style={{ color: C.ink, fontWeight: "600" }}>Unblock</Text>
              </Pressable>
            </View>
          ))}
        </Card>
      )}
    </ScrollView>
  );
}
