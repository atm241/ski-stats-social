import Ionicons from "@expo/vector-icons/Ionicons";
import { type Href, router } from "expo-router";
import type { ComponentProps } from "react";
import { Pressable, Text } from "react-native";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { Card, Section, useStyles } from "./ui";

type Item = { title: string; icon: ComponentProps<typeof Ionicons>["name"]; to: Href };

const page = (path: string, title: string): Href => ({ pathname: "/web3d", params: { path, title } });

const FIND_FRIENDS: Item = { title: "Find friends", icon: "person-add-outline", to: "/people" };
const WHOS_SKIING: Item = { title: "Who’s skiing", icon: "calendar-outline", to: "/plans" };
const ITEMS: Item[] = [
  { title: "Crew Radar", icon: "radio-outline", to: "/radar" },
  { title: "Challenges", icon: "trophy-outline", to: page("/challenges", "Challenges") },
];

/** Everything you do with friends, grouped as on the website's Crew page. */
export function CrewSection() {
  const { token } = useAuth();
  const { colors: C } = useTheme();
  const s = useStyles();
  const items = token ? [WHOS_SKIING, FIND_FRIENDS, ...ITEMS] : ITEMS;
  return (
    <Section title="Crew">
      <Card>
        {items.map((item, i) => (
          <Pressable
            key={item.title}
            onPress={() => router.push(item.to)}
            accessibilityRole="button"
            style={({ pressed }) => [s.row, i === items.length - 1 && { borderBottomWidth: 0 }, pressed && { backgroundColor: C.raised }]}
          >
            <Ionicons name={item.icon} size={18} color={C.accent} />
            <Text style={[s.title, { flex: 1 }]}>{item.title}</Text>
            <Ionicons name="chevron-forward" size={16} color={C.inkFaint} />
          </Pressable>
        ))}
      </Card>
    </Section>
  );
}
