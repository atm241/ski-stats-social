import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from "react-native";
import { NEW_SKIER_NAME } from "@shared/avatars";
import { Button, Loading, useStyles } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";

/** Your name and username: the first screen of a new account (`welcome`), and "Edit name" on the You tab. */
export default function NamesScreen() {
  const { ready, me } = useAuth();
  const { welcome } = useLocalSearchParams<{ welcome?: string }>();
  return (
    <>
      <Stack.Screen options={{ title: welcome ? "Welcome to Gapr" : "Edit name" }} />
      {me ? <NamesForm me={me} welcome={Boolean(welcome)} /> : <Loading error={ready ? "Couldn't load your account. Check your connection, then change your name on the You tab." : null} />}
    </>
  );
}

function NamesForm({ me, welcome }: { me: { username: string; displayName: string }; welcome: boolean }) {
  const { colors: C } = useTheme();
  const s = useStyles();
  const { token, saveMe } = useAuth();
  const [name, setName] = useState(me.displayName === NEW_SKIER_NAME ? "" : me.displayName);
  const [username, setUsername] = useState(me.username);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await saveMe(await api("/api/me", { method: "PATCH", token, body: JSON.stringify({ displayName: name, username }) }));
      if (welcome) router.dismissTo("/");
      else router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  const label = { color: C.ink, fontSize: 14, fontWeight: "600" } as const;
  const hint = { color: C.inkSoft, fontSize: 13 } as const;
  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 20 }} keyboardShouldPersistTaps="handled">
        {welcome && <Text style={{ color: C.inkSoft, fontSize: 15, lineHeight: 21 }}>What should your friends see on your ski days?</Text>}
        <View style={{ gap: 6 }}>
          <Text style={label}>Name</Text>
          <TextInput value={name} onChangeText={setName} placeholder="The name your friends know" placeholderTextColor={C.inkFaint} accessibilityLabel="Name" autoFocus={welcome} autoComplete="name" autoCapitalize="words" maxLength={40} style={s.input} />
        </View>
        <View style={{ gap: 6 }}>
          <Text style={label}>Username</Text>
          <TextInput value={username} onChangeText={setUsername} accessibilityLabel="Username" autoCapitalize="none" autoCorrect={false} maxLength={20} style={s.input} />
          <Text style={hint}>Friends can search for it. Letters, numbers and underscores.</Text>
        </View>
        {error && <Text style={{ color: C.bad }}>{error}</Text>}
        <Button title={busy ? "Saving…" : welcome ? "Continue" : "Save"} onPress={() => void save()} disabled={busy || !name.trim() || !username.trim()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
