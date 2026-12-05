import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { FlatList, Pressable, RefreshControl, Text, View } from "react-native";
import type { ApiFeed } from "@shared/apiTypes";
import { DayRow, Loading, s } from "@/components/ui";
import { useApi } from "@/lib/useApi";
import { C } from "@/lib/theme";

/** Your days and the people you follow; everyone's while you follow nobody yet. */
export default function FeedScreen() {
  const { data, error, loading, reload } = useApi<ApiFeed>("/api/feed");
  if (!data) return <Loading error={error} />;
  return (
    <FlatList
      style={s.screen}
      data={data.days}
      keyExtractor={(d) => d.id}
      renderItem={({ item }) => <DayRow day={item} />}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={C.accent} />}
      ListHeaderComponent={
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 }}>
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
      }
      ListEmptyComponent={<Text style={{ color: C.inkSoft, padding: 16 }}>No days yet.</Text>}
    />
  );
}
