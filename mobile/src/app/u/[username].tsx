import { router, Stack, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";
import { ProfileView } from "@/components/Profile";
import { Section } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { blockPerson, reportContent } from "@/lib/safety";
import { useTheme } from "@/lib/theme";

export default function UserScreen() {
  const { username } = useLocalSearchParams<{ username: string }>();
  const { me, token } = useAuth();
  const { colors: C } = useTheme();
  const isOther = Boolean(me && username && me.username !== username);

  return (
    <>
      <Stack.Screen options={{ title: `@${username}` }} />
      <ProfileView
        username={username}
        footer={
          isOther ? (
            <Section title="Safety">
              <View style={{ paddingHorizontal: 16, flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
                <Text accessibilityRole="button" onPress={() => reportContent(token, "user", username)} style={{ color: C.inkSoft, paddingVertical: 8 }}>
                  Report @{username}
                </Text>
                <Text accessibilityRole="button" onPress={() => blockPerson(token, username, () => router.dismissTo("/"))} style={{ color: C.bad, paddingVertical: 8 }}>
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
