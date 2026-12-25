import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";
import { Pressable, Text, View } from "react-native";
import type { ApiSkiPlans, ApiUser } from "@shared/apiTypes";
import { goingText, localToday, planDayLabel, soonPlaces } from "@shared/skiPlansShared";
import { useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";
import { Avatar, Card, useStyles } from "./ui";

export function Faces({ people, size = 28 }: { people: ApiUser[]; size?: number }) {
  return (
    <View style={{ flexDirection: "row" }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {people.slice(0, 4).map((u, i) => (
        <View key={u.username} style={{ marginLeft: i ? -8 : 0 }}>
          <Avatar user={u} size={size} />
        </View>
      ))}
    </View>
  );
}

/** Above the feed: who's skiing in the next week, or one line to start it off. Nothing if it can't load. */
export function PlansStrip() {
  const { colors: C } = useTheme();
  const s = useStyles();
  const { data, refresh } = useApi<ApiSkiPlans>("/api/plans");
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (opened.current) refresh();
      opened.current = true;
    }, [refresh]),
  );
  if (!data) return null;
  const today = localToday();
  const { shown, more } = soonPlaces(data, today);
  if (!shown.length && !data.friends) return null;
  return (
    <Card style={{ marginTop: 4, marginBottom: 14 }}>
      <Pressable onPress={() => router.push("/plans")} accessibilityRole="button" accessibilityHint="Opens who’s skiing" style={({ pressed }) => pressed && { backgroundColor: C.raised }}>
        {shown.length === 0 && (
          <View style={[s.row, { borderBottomWidth: 0, minHeight: 48 }]}>
            <Ionicons name="calendar-outline" size={18} color={C.accent} />
            <Text style={[s.title, { flex: 1 }]}>Going skiing? Let your friends know.</Text>
            <Ionicons name="chevron-forward" size={16} color={C.inkFaint} />
          </View>
        )}
        {shown.map((p, i) => (
          <View key={`${p.date} ${p.slug}`} style={[s.row, i === shown.length - 1 && !more && { borderBottomWidth: 0 }]}>
            <Faces people={p.people} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.title}>
                {goingText(p)}
                <Text style={{ color: C.inkSoft, fontWeight: "400" }}> at {p.name}</Text>
              </Text>
              <Text style={s.sub}>
                {planDayLabel(p.date, today)}
                {p.snow ? ` · ${p.snow}` : ""}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={C.inkFaint} />
          </View>
        ))}
        {more > 0 && <Text style={[s.sub, { marginTop: 0, paddingHorizontal: 16, paddingVertical: 10 }]}>{more} more this week</Text>}
      </Pressable>
    </Card>
  );
}
