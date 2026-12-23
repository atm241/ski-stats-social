import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { usePush } from "@/lib/push";
import { useTheme } from "@/lib/theme";
import { Button } from "./ui";

const STORE_KEY = "gapr.notifyCard";

/** Offers notifications once, in the feed, before iOS asks its own question. "Not now" puts it away for good. */
export function NotifyCard() {
  const { colors: C } = useTheme();
  const { state, turnOn } = usePush();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    SecureStore.getItemAsync(STORE_KEY).then(
      (saved) => live && setOpen(saved !== "done"),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);

  if (!open || state !== "ask") return null;
  const done = () => {
    setOpen(false);
    void SecureStore.setItemAsync(STORE_KEY, "done").catch(() => {});
  };
  return (
    <View style={{ marginHorizontal: 16, marginBottom: 14, padding: 16, gap: 12, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.surface }}>
      <View style={{ gap: 4 }}>
        <Text style={{ color: C.ink, fontSize: 15, fontWeight: "600" }}>Know when your friends ski?</Text>
        <Text style={{ color: C.inkSoft, fontSize: 13, lineHeight: 18 }}>Get a notification for their new days, and for comments and kudos on yours. You can turn off any kind later.</Text>
      </View>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Button title="Not now" kind="ghost" onPress={done} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Turn on" onPress={() => void turnOn().finally(done)} />
        </View>
      </View>
    </View>
  );
}
