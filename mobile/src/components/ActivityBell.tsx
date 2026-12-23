import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import { badgeText } from "@shared/activityShared";
import { useTheme } from "@/lib/theme";

/** Opens what your friends did, with how much of it is new. */
export function ActivityBell({ unread }: { unread: number }) {
  const { colors: C } = useTheme();
  return (
    <Pressable
      onPress={() => router.push("/activity")}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={unread ? `Activity, ${unread} new` : "Activity"}
      style={({ pressed }) => ({ marginRight: 16, padding: 4, opacity: pressed ? 0.6 : 1 })}
    >
      <Ionicons name="notifications-outline" size={23} color={C.ink} />
      {unread > 0 && (
        <View style={{ position: "absolute", top: -2, right: -4, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", backgroundColor: C.accent }}>
          <Text style={{ color: C.bg, fontSize: 11, fontWeight: "700" }}>{badgeText(unread)}</Text>
        </View>
      )}
    </Pressable>
  );
}
