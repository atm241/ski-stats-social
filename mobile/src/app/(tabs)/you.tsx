import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useState } from "react";
import { Alert, Platform, Pressable, ScrollView, Switch, Text, TextInput, View } from "react-native";
import { ConnectWatchSection } from "@/components/ConnectWatch";
import { CrewSection } from "@/components/CrewSection";
import { HealthSection } from "@/components/HealthSync";
import { ProfileView } from "@/components/Profile";
import { Button, Loading, Section, useStyles } from "@/components/ui";
import { api } from "@/lib/api";
import { canChangeIcon, useMatchIcon } from "@/lib/appIcon";
import { useAuth } from "@/lib/auth";
import { openPage } from "@/lib/safety";
import { PALETTES, THEME_META, useTheme, type GaprThemeName } from "@/lib/theme";

export default function YouScreen() {
  const { ready, me, token } = useAuth();
  const { colors: C } = useTheme();
  const s = useStyles();
  if (!ready) return <Loading />;
  if (!me)
    return (
      <ScrollView style={s.screen} contentContainerStyle={{ flexGrow: 1, paddingBottom: 40 }}>
        <View style={{ alignItems: "center", gap: 14, paddingHorizontal: 24, paddingTop: 80, paddingBottom: 16 }}>
          <Text style={{ color: C.ink, fontSize: 22, fontWeight: "600" }}>Gapr</Text>
          <Text style={{ color: C.inkSoft, textAlign: "center", maxWidth: 300 }}>
            {token
              ? "You're signed in, but Gapr can't be reached. Your profile shows up here once you're back online."
              : "Sign in to see your days, your crew's, and where you stand."}
          </Text>
          {!token && <Button title="Sign in" onPress={() => router.push("/sign-in")} />}
        </View>
        <CrewSection />
        <AppearanceSection />
        <AboutSection />
      </ScrollView>
    );
  return (
    <ProfileView
      username={me.username}
      editable
      links={<CrewSection />}
      footer={
        <>
          <AppearanceSection />
          <HealthSection />
          <ConnectWatchSection />
          <AccountActions username={me.username} />
          <AboutSection />
        </>
      }
    />
  );
}

const THEME_ORDER: GaprThemeName[] = ["paper", "obsidian", "alpenglow"];

/** Theme picker: switch palette across mobile screens and embedded 3D views. */
function AppearanceSection() {
  const { name: active, colors: C, setTheme } = useTheme();
  const icon = useMatchIcon();
  return (
    <Section title="Appearance">
      <View style={{ paddingHorizontal: 16, gap: 10 }}>
        {THEME_ORDER.map((name) => {
          const meta = THEME_META[name];
          const isActive = name === active;
          const p = PALETTES[name];
          return (
            <Pressable
              key={name}
              onPress={() => (setTheme(name), icon.themePicked(name))}
              accessibilityRole="radio"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={meta.label}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 14,
                padding: 14,
                borderRadius: 16,
                borderWidth: isActive ? 1.5 : 1,
                borderColor: isActive ? C.accent : C.line,
                backgroundColor: pressed ? C.raised : C.surface,
              })}
            >
              <View style={{ width: 52, height: 52, borderRadius: 12, backgroundColor: p.bg, borderWidth: 1, borderColor: p.lineStrong, padding: 6, justifyContent: "space-between" }}>
                <View style={{ height: 8, width: 30, borderRadius: 4, backgroundColor: p.accent }} />
                <View style={{ height: 6, width: 22, borderRadius: 3, backgroundColor: p.surface, borderWidth: 1, borderColor: p.line }} />
                <View style={{ height: 6, width: 36, borderRadius: 3, backgroundColor: p.speed }} />
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Text style={{ color: C.ink, fontSize: 15, fontWeight: "700" }} numberOfLines={1}>
                    {meta.label}
                  </Text>
                  {isActive && (
                    <View style={{ borderRadius: 99, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: `${C.accent}22`, borderWidth: 1, borderColor: `${C.accent}66` }}>
                      <Text style={{ color: C.accent, fontSize: 9, fontWeight: "800", letterSpacing: 1 }}>ACTIVE</Text>
                    </View>
                  )}
                </View>
                <Text style={{ color: C.inkSoft, fontSize: 12 }} numberOfLines={2}>
                  {meta.blurb}
                </Text>
                <View style={{ flexDirection: "row", gap: 6 }}>
                  {meta.swatches.map((hex) => (
                    <View key={hex} style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: hex, borderWidth: 1, borderColor: C.lineStrong }} />
                  ))}
                </View>
              </View>
              <Ionicons name={isActive ? "checkmark-circle" : "ellipse-outline"} size={22} color={isActive ? C.accent : C.inkFaint} />
            </Pressable>
          );
        })}
        {canChangeIcon && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 6 }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ color: C.ink, fontSize: 15 }}>Match app icon to theme</Text>
              <Text style={{ color: icon.failed ? C.bad : C.inkSoft, fontSize: 12 }}>
                {icon.failed ? "The icon couldn't be changed. Try again." : "iPhone shows a message each time the icon changes."}
              </Text>
            </View>
            <Switch value={icon.on} onValueChange={(next) => void icon.setMatch(next, active)} trackColor={{ true: C.accent }} accessibilityLabel="Match app icon to theme" />
          </View>
        )}
      </View>
    </Section>
  );
}

const PAGES = [
  ["/support", "Support"],
  ["/guidelines", "Community rules"],
  ["/privacy", "Privacy"],
  ["/terms", "Terms"],
] as const;

/** Links to the website's help and legal pages. */
function AboutSection() {
  const { colors: C } = useTheme();
  return (
    <Section title="About">
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 20, rowGap: 4, paddingHorizontal: 16 }}>
        {PAGES.map(([path, label]) => (
          <Text key={path} accessibilityRole="link" onPress={() => openPage(path)} style={{ color: C.accent, paddingVertical: 8 }}>
            {label}
          </Text>
        ))}
      </View>
    </Section>
  );
}

function AccountActions({ username }: { username: string }) {
  const { token, signOut } = useAuth();
  const { colors: C } = useTheme();
  const s = useStyles();
  const [deleting, setDeleting] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const destroy = async () => {
    setBusy(true);
    try {
      await api("/api/me", { method: "DELETE", token, body: JSON.stringify({ confirm: typed }) });
      await signOut();
      if (Platform.OS !== "web") Alert.alert("Account deleted", "Your account and all your days were deleted.");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Account">
      <View style={{ paddingHorizontal: 16, gap: 10 }}>
        <Button title="3D replay figure" kind="ghost" onPress={() => router.push({ pathname: "/web3d", params: { path: "/fit", title: "3D replay figure" } })} />
        <Button title="Notifications" kind="ghost" onPress={() => router.push("/notifications")} />
        <Button title="Blocked people" kind="ghost" onPress={() => router.push("/blocked")} />
        <Button title="Sign out" kind="ghost" onPress={signOut} />
        {!deleting ? (
          <Text onPress={() => setDeleting(true)} style={{ color: C.bad, textAlign: "center", paddingVertical: 10 }}>
            Delete my account
          </Text>
        ) : (
          <View style={{ gap: 10, borderWidth: 1, borderColor: `${C.bad}66`, borderRadius: 12, padding: 14 }}>
            <Text style={{ color: C.ink }}>This permanently deletes @{username}, every day and GPS track, your follows and sync tokens. It can&apos;t be undone.</Text>
            <TextInput value={typed} onChangeText={setTyped} placeholder={`Type ${username} to confirm`} placeholderTextColor={C.inkFaint} autoCapitalize="none" autoCorrect={false} style={s.input} />
            {error && <Text style={{ color: C.bad }}>{error}</Text>}
            <Button title={busy ? "Deleting…" : "Delete forever"} onPress={destroy} disabled={busy || typed.trim().toLowerCase() !== username} />
            <Text onPress={() => (setDeleting(false), setTyped(""))} style={{ color: C.inkSoft, textAlign: "center", paddingVertical: 6 }}>
              Cancel
            </Text>
          </View>
        )}
      </View>
    </Section>
  );
}
