import Ionicons from "@expo/vector-icons/Ionicons";
import { Tabs } from "expo-router";
import { useTheme } from "@/lib/theme";

export default function TabsLayout() {
  const { colors: C } = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: C.bg },
        headerTintColor: C.ink,
        headerTitleStyle: { color: C.ink },
        headerShadowVisible: false,
        tabBarStyle: { backgroundColor: C.surface, borderTopColor: C.line },
        tabBarActiveTintColor: C.accent,
        tabBarInactiveTintColor: C.inkSoft,
        sceneStyle: { backgroundColor: C.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Feed", tabBarIcon: ({ color, size }) => <Ionicons name="pulse" size={size} color={String(color)} /> }} />
      <Tabs.Screen name="mountains" options={{ title: "Mountains", tabBarIcon: ({ color, size }) => <Ionicons name="map" size={size} color={String(color)} /> }} />
      <Tabs.Screen name="record" options={{ title: "Record", tabBarIcon: ({ color, size }) => <Ionicons name="radio-button-on" size={size} color={String(color)} /> }} />
      <Tabs.Screen name="leaderboard" options={{ title: "Leaderboard", tabBarIcon: ({ color, size }) => <Ionicons name="podium" size={size} color={String(color)} /> }} />
      <Tabs.Screen name="you" options={{ title: "You", tabBarIcon: ({ color, size }) => <Ionicons name="person-circle" size={size} color={String(color)} /> }} />
    </Tabs>
  );
}
