import { useState } from "react";
import { Platform, Text, TextInput, View } from "react-native";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { Button, Section, useStyles } from "./ui";

/** Enter the code the watch app is showing to connect it to this account. */
export function ConnectWatchSection() {
  const { token } = useAuth();
  const { colors: C } = useTheme();
  const s = useStyles();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  if (!token || Platform.OS === "android") return null;

  const connect = async () => {
    setBusy(true);
    try {
      await api("/api/watch/approve", { method: "POST", token, body: JSON.stringify({ code }) });
      setCode("");
      setResult({ ok: true, text: "Connected. Your watch will show it in a few seconds." });
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Apple Watch app">
      <View style={{ paddingHorizontal: 16, gap: 10 }}>
        <Text style={{ color: C.inkSoft, fontSize: 13 }}>The watch app comes with this one. If it isn&apos;t on your watch yet, install it from the Watch app on this iPhone, or from Gapr&apos;s page in TestFlight. Then open it, tap Connect account, and enter the code it shows.</Text>
        <TextInput
          value={code}
          onChangeText={setCode}
          maxLength={10}
          placeholder="Code from your watch"
          accessibilityLabel="Code from your watch"
          placeholderTextColor={C.inkFaint}
          autoCapitalize="characters"
          autoCorrect={false}
          style={s.input}
        />
        <Button title={busy ? "Connecting…" : "Connect watch"} kind="ghost" onPress={connect} disabled={busy || !code.trim()} />
        {result && <Text style={{ color: result.ok ? C.good : C.bad, fontSize: 13 }}>{result.text}</Text>}
      </View>
    </Section>
  );
}
