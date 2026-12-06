import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Alert, Platform, Text, View } from "react-native";
import { ProfileView } from "@/components/Profile";
import { Section } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { C } from "@/lib/theme";

export default function UserScreen() {
  const { username } = useLocalSearchParams<{ username: string }>();
  const { me, token } = useAuth();
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const isOther = Boolean(me && username && me.username !== username);

  const reportUser = () => {
    const submit = async (reason: string) => {
      setBusy(true);
      try {
        await api("/api/safety/report", {
          method: "POST",
          token,
          body: JSON.stringify({ targetType: "user", targetId: username, reason }),
        });
        if (Platform.OS !== "web") Alert.alert("Report received", "Thanks — we'll review this account.");
      } catch (e) {
        if (Platform.OS !== "web") Alert.alert("Couldn't send report", e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    };
    if (Platform.OS === "web") {
      void submit("inappropriate");
      return;
    }
    Alert.alert(`Report @${username}`, "Why are you reporting this account?", [
      { text: "Spam or fake stats", onPress: () => void submit("spam") },
      { text: "Abusive or inappropriate", onPress: () => void submit("abuse") },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  const blockUser = () => {
    const confirm = async () => {
      setBusy(true);
      try {
        await api("/api/safety/block", {
          method: "POST",
          token,
          body: JSON.stringify({ username }),
        });
        setBlocked(true);
        if (Platform.OS !== "web") Alert.alert("Blocked", `@${username} is now hidden from your feed and comments.`);
        router.back();
      } catch (e) {
        if (Platform.OS !== "web") Alert.alert("Couldn't block user", e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    };
    if (Platform.OS === "web") {
      void confirm();
      return;
    }
    Alert.alert(`Block @${username}?`, "Their days, comments, and pins will immediately be hidden from you.", [
      { text: "Block", style: "destructive", onPress: () => void confirm() },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  return (
    <>
      <Stack.Screen options={{ title: `@${username}` }} />
      <ProfileView
        username={username}
        footer={
          isOther && !blocked ? (
            <Section title="Safety">
              <View style={{ paddingHorizontal: 16, flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
                <Text onPress={busy ? undefined : reportUser} style={{ color: C.inkSoft, paddingVertical: 8 }}>
                  Report @{username}
                </Text>
                <Text onPress={busy ? undefined : blockUser} style={{ color: C.bad, paddingVertical: 8 }}>
                  Block @{username}
                </Text>
              </View>
            </Section>
          ) : undefined
        }
      />
    </>
  );
}
