import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { HealthAutoSync } from "@/components/HealthSync";
import { PushSync } from "@/components/PushSync";
import { AuthProvider } from "@/lib/auth";
import "@/lib/backgroundLocation";
import { ThemeProvider, useTheme } from "@/lib/theme";

export default function RootLayout() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <HealthAutoSync />
        <RootStack />
        <PushSync />
      </AuthProvider>
    </ThemeProvider>
  );
}

function RootStack() {
  const { colors: C, isLight } = useTheme();
  return (
    <>
      <StatusBar style={isLight ? "dark" : "light"} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: C.bg },
          headerTintColor: C.ink,
          headerTitleStyle: { fontWeight: "600" },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: "minimal", // just the arrow
          contentStyle: { backgroundColor: C.bg },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ title: "Home", headerShown: false }} />
        <Stack.Screen name="day/[id]" options={{ title: "Day" }} />
        <Stack.Screen name="trip/[id]" options={{ title: "Trip" }} />
        <Stack.Screen name="radar" options={{ title: "Crew Radar" }} />
        <Stack.Screen name="u/[username]" options={{ title: "" }} />
        {/* iOS 26 goes back on a swipe from anywhere on the screen, which steals drags on the map: edge only here. */}
        <Stack.Screen name="replay/[id]" options={{ title: "3D replay", headerTransparent: false, fullScreenGestureEnabled: false }} />
        <Stack.Screen name="web3d" options={{ title: "3D Map", headerTransparent: false, fullScreenGestureEnabled: false }} />
        <Stack.Screen name="trail/[mountain]/[trail]" options={{ title: "Trail" }} />
        <Stack.Screen name="blocked" options={{ title: "Blocked people" }} />
        <Stack.Screen name="activity" options={{ title: "Activity" }} />
        <Stack.Screen name="notifications" options={{ title: "Notifications" }} />
        <Stack.Screen name="plans" options={{ title: "Who’s skiing" }} />
        <Stack.Screen name="people" options={{ title: "Find friends" }} />
        <Stack.Screen name="import" options={{ title: "Past days" }} />
        <Stack.Screen name="names" options={{ title: "Edit name" }} />
        <Stack.Screen name="sign-in" options={{ title: "Sign in", presentation: "modal" }} />
        <Stack.Screen name="auth" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}
