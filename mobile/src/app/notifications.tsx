import { useState } from "react";
import { Alert, Linking, ScrollView, Switch, Text, View } from "react-native";
import { ACTIVITY_HINT, ACTIVITY_KINDS, ACTIVITY_LABEL, type ActivityKind } from "@shared/activityShared";
import type { ApiNotificationSettings } from "@shared/apiTypes";
import { Button, Card, Loading, useStyles } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { usePush } from "@/lib/push";
import { useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

/** Which activity you hear about, and whether this iPhone shows it. */
export default function NotificationsScreen() {
  const s = useStyles();
  const { data, error } = useApi<ApiNotificationSettings>("/api/me/notifications");
  if (!data) return <Loading error={error} />;
  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingTop: 12, paddingBottom: 40, gap: 20 }}>
      {data.push && <ThisPhone />}
      <Kinds initial={data.off} known={data.kinds} />
    </ScrollView>
  );
}

function ThisPhone() {
  const { colors: C } = useTheme();
  const { state, turnOn } = usePush();
  if (!state || state === "unavailable") return null;
  const text = {
    ask: "Get these on your lock screen as they happen.",
    on: "This iPhone gets a notification for the kinds below.",
    off: "Notifications for Gapr are off in iPhone Settings. You'll still see everything in Activity.",
  }[state];
  return (
    <View style={{ paddingHorizontal: 16, gap: 12 }}>
      <Text style={{ color: C.inkSoft, fontSize: 14, lineHeight: 20 }}>{text}</Text>
      {state === "ask" && <Button title="Turn on notifications" onPress={() => void turnOn()} />}
      {state === "off" && <Button title="Open iPhone Settings" kind="ghost" onPress={() => void Linking.openSettings()} />}
    </View>
  );
}

/** `known` is what the site can switch. A site older than this app doesn't say, and doesn't have rope drops. */
function Kinds({ initial, known }: { initial: string[]; known?: string[] }) {
  const { colors: C } = useTheme();
  const { token } = useAuth();
  const s = useStyles();
  const kinds = ACTIVITY_KINDS.filter((k) => (known ? known.includes(k) : k !== "opening"));
  const [off, setOff] = useState(initial);
  const flip = (kind: ActivityKind, on: boolean) => {
    const set = (enabled: boolean) => setOff((list) => (enabled ? list.filter((k) => k !== kind) : [...list, kind]));
    set(on);
    api("/api/me/notifications", { method: "PATCH", token, body: JSON.stringify({ kind, on }) }).catch((e: unknown) => {
      set(!on);
      Alert.alert("Couldn't save that", e instanceof Error ? e.message : String(e));
    });
  };
  return (
    <Card>
      {kinds.map((kind, i) => (
        <View key={kind} style={[s.row, i === kinds.length - 1 && { borderBottomWidth: 0 }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.title}>{ACTIVITY_LABEL[kind]}</Text>
            <Text style={s.sub}>{ACTIVITY_HINT[kind]}</Text>
          </View>
          <Switch value={!off.includes(kind)} onValueChange={(on) => flip(kind, on)} trackColor={{ true: C.accent }} accessibilityLabel={ACTIVITY_LABEL[kind]} />
        </View>
      ))}
    </Card>
  );
}
