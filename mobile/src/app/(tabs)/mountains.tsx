import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Card, Loading, s, Section } from "@/components/ui";
import { C } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

interface MountainEntry {
  slug: string;
  name: string;
  resorts: string[];
}

const STUDIO_SHORTCUTS = [
  { title: "Global 3D Atlas", sub: "4,900+ resorts & backcountry", path: "/explore", icon: "globe-outline" as const, color: C.accent },
  { title: "3D Fit Studio", sub: "Custom hex skier & boarder", path: "/fit", icon: "sparkles-outline" as const, color: C.uphill },
  { title: "Crew Trip Planner", sub: "Vote on 3D destinations", path: "/trips/plan", icon: "compass-outline" as const, color: C.good },
  { title: "Crew Challenges", sub: "Season goals & club standings", path: "/challenges", icon: "trophy-outline" as const, color: C.vert },
];

export default function MountainsTab() {
  const { data, error } = useApi<{ mountains: MountainEntry[] }>("/api/mountains");
  const [query, setQuery] = useState("");

  if (!data) return <Loading error={error} />;

  const q = query.trim().toLowerCase();
  const shown = data.mountains.filter((m) => !q || m.name.toLowerCase().includes(q) || m.resorts.some((r) => r.toLowerCase().includes(q)));

  const open3D = (path: string, title: string) =>
    router.push({ pathname: "/web3d", params: { path, title } });

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 32 }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 10 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {STUDIO_SHORTCUTS.map((item) => (
            <Pressable
              key={item.path}
              onPress={() => open3D(item.path, item.title)}
              style={{
                width: "48.5%",
                backgroundColor: C.surface,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: C.line,
                padding: 12,
                gap: 6,
              }}
            >
              <Ionicons name={item.icon} size={18} color={item.color} />
              <Text style={{ color: C.ink, fontSize: 14, fontWeight: "600" }}>{item.title}</Text>
              <Text style={{ color: C.inkSoft, fontSize: 11 }}>{item.sub}</Text>
            </Pressable>
          ))}
        </View>

        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={`Search ${data.mountains.length} prebuilt 3D mountains…`}
          placeholderTextColor={C.inkFaint}
          style={s.input}
        />
      </View>

      <Section title={`3D Mountains (${shown.length})`}>
        <Card>
          {shown.map((m) => (
            <View key={m.slug} style={[s.row, { justifyContent: "space-between" }]}>
              <Pressable onPress={() => open3D(`/mountains/${m.slug}`, m.name)} style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
                <Ionicons name="cube-outline" size={18} color={C.accent} />
                <Text style={[s.title, { flex: 1 }]} numberOfLines={1}>
                  {m.name}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => open3D(`/mountains/${m.slug}/planner`, `${m.name} Planner`)}
                style={[s.chip, { paddingVertical: 4, paddingHorizontal: 8 }]}
              >
                <Text style={{ color: C.accent, fontSize: 11, fontWeight: "600" }}>Tour 3D</Text>
              </Pressable>
            </View>
          ))}
          {shown.length === 0 && (
            <Text style={{ padding: 16, color: C.inkSoft, textAlign: "center" }}>
              No prebuilt resort matches — open Global 3D Atlas above to build any peak on Earth!
            </Text>
          )}
        </Card>
      </Section>
    </ScrollView>
  );
}
