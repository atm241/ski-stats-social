import Ionicons from "@expo/vector-icons/Ionicons";
import { type Href, router } from "expo-router";
import type { ComponentProps } from "react";
import { Pressable, Text, View } from "react-native";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { Button, Card, useStyles } from "./ui";

type Step = { title: string; hint: string; icon: ComponentProps<typeof Ionicons>["name"]; to: Href };

const DAYS: Step[] = [
  { title: "Record a day", hint: "Start it on your first chair", icon: "radio-button-on", to: "/record" },
  { title: "Bring in past days", hint: "From Slopes, Garmin, Strava or a GPX file", icon: "cloud-upload-outline", to: { pathname: "/web3d", params: { path: "/upload", title: "Past days" } } },
];
const FRIENDS: Step = { title: "Add friends", hint: "See their days here, and send your invite link", icon: "person-add-outline", to: "/people" };

/** Top of the feed for someone new: what Gapr is, then what's left to do. Goes away once they have a day and a friend. */
export function FirstSteps({ hasDays, hasFriends }: { hasDays: boolean; hasFriends: boolean }) {
  const { colors: C } = useTheme();
  const s = useStyles();
  const { token } = useAuth();

  if (!token) {
    return (
      <Card style={{ padding: 16, gap: 12, marginBottom: 14 }}>
        <View style={{ gap: 4 }}>
          <Text style={{ color: C.ink, fontSize: 20, fontWeight: "700" }}>Your crew&apos;s ski days in one place</Text>
          <Text style={{ color: C.inkSoft, fontSize: 14, lineHeight: 20 }}>Record on your phone or bring in days from another app. Everyone&apos;s are measured the same way.</Text>
        </View>
        <Button title="Sign in or create an account" onPress={() => router.push("/sign-in")} />
      </Card>
    );
  }

  const steps = [...(hasDays ? [] : DAYS), ...(hasFriends ? [] : [FRIENDS])];
  if (!steps.length) return null;
  return (
    <Card style={{ marginBottom: 14 }}>
      <Text style={{ color: C.ink, fontSize: 17, fontWeight: "700", paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 }}>{hasDays ? "Ski with friends" : "Get started"}</Text>
      {steps.map((step, i) => (
        <Pressable
          key={step.title}
          onPress={() => router.push(step.to)}
          accessibilityRole="button"
          style={({ pressed }) => [s.row, i === steps.length - 1 && { borderBottomWidth: 0 }, pressed && { backgroundColor: C.raised }]}
        >
          <Ionicons name={step.icon} size={20} color={C.accent} />
          <View style={{ flex: 1 }}>
            <Text style={s.title}>{step.title}</Text>
            <Text style={s.sub}>{step.hint}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={C.inkFaint} />
        </Pressable>
      ))}
    </Card>
  );
}
