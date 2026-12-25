import * as Linking from "expo-linking";
import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Button, useStyles } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { openPage } from "@/lib/safety";
import { useTheme } from "@/lib/theme";

const DEMO = ["dana", "priya", "alex", "kai"];

/**
 * Email sign-in: the server emails a link; opening it on the phone ends in gapr://auth?token=…,
 * which the auth route stores. In development (no email provider) the server hands the link back.
 */
export default function SignInScreen() {
  const { colors: C } = useTheme();
  const s = useStyles();
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<{ to: string; devLink?: string; needsCode?: boolean; again?: boolean } | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ sentTo: string; devLink?: string; needsCode?: boolean }>("/api/auth/link", { method: "POST", body: JSON.stringify({ email }) });
      setSent({ to: r.sentTo, devLink: r.devLink, needsCode: r.needsCode, again: sent !== null });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  /** App review only: the server asks for a code instead of emailing that one address. */
  const enterCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const { token } = await api<{ token: string }>("/api/auth/review", { method: "POST", body: JSON.stringify({ email, code }) });
      await signIn(token);
      router.dismissTo("/");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const demo = async (username: string) => {
    try {
      const { token } = await api<{ token: string }>("/api/auth/dev", { method: "POST", body: JSON.stringify({ username }) });
      await signIn(token);
      router.dismissTo("/you");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }} keyboardShouldPersistTaps="handled">
        {!sent ? (
          <>
            <Text style={{ color: C.inkSoft }}>We&apos;ll email you a link. Open it on this phone and you&apos;re in, no password.</Text>
            <TextInput value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor={C.inkFaint} keyboardType="email-address" autoCapitalize="none" autoComplete="email" style={s.input} />
            <Button title={busy ? "Sending…" : "Email me a link"} onPress={send} disabled={busy || !email.includes("@")} />
            <Text style={{ color: C.inkSoft, fontSize: 12, textAlign: "center" }}>
              By signing in you accept the{" "}
              <Text accessibilityRole="link" onPress={() => openPage("/terms")} style={{ textDecorationLine: "underline" }}>
                terms
              </Text>{" "}
              and{" "}
              <Text accessibilityRole="link" onPress={() => openPage("/guidelines")} style={{ textDecorationLine: "underline" }}>
                community rules
              </Text>
              . The{" "}
              <Text accessibilityRole="link" onPress={() => openPage("/privacy")} style={{ textDecorationLine: "underline" }}>
                privacy policy
              </Text>{" "}
              says what we store.
            </Text>
          </>
        ) : sent.needsCode ? (
          <>
            <Text style={{ color: C.ink, fontSize: 18, fontWeight: "600" }}>Enter your code</Text>
            <TextInput value={code} onChangeText={setCode} accessibilityLabel="Code" autoCapitalize="none" autoCorrect={false} style={s.input} />
            <Button title={busy ? "Signing in…" : "Sign in"} onPress={() => void enterCode()} disabled={busy || !code.trim()} />
          </>
        ) : (
          <>
            <Text style={{ color: C.ink, fontSize: 18, fontWeight: "600" }}>Check {sent.to}</Text>
            <Text style={{ color: C.inkSoft }}>Tap the link in the email on this phone. It expires in 15 minutes.</Text>
            <Text style={{ color: C.inkSoft, fontSize: 13 }}>{sent.again ? "Sent again. Use the newest email, and check your spam folder." : "Nothing after a minute? Check your spam folder."}</Text>
            <Button title={busy ? "Sending…" : "Send it again"} kind="ghost" onPress={() => void send()} disabled={busy} />
            <Text accessibilityRole="button" onPress={() => (setSent(null), setError(null))} style={{ color: C.accent, textAlign: "center", paddingVertical: 8 }}>
              Use a different email
            </Text>
            {sent.devLink && <Button title="Open the link (dev)" kind="ghost" onPress={() => Linking.openURL(sent.devLink!)} />}
          </>
        )}
        {error && <Text style={{ color: C.bad }}>{error}</Text>}

        {__DEV__ && (
          <View style={{ marginTop: 20, gap: 8 }}>
            <Text style={{ color: C.inkFaint, fontSize: 12 }}>DEV: SIGN IN AS A DEMO SKIER</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {DEMO.map((u) => (
                <Pressable key={u} onPress={() => demo(u)} style={[s.chip, { backgroundColor: C.raised, borderWidth: 1, borderColor: C.lineStrong }]}>
                  <Text style={{ color: C.ink }}>{u}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
