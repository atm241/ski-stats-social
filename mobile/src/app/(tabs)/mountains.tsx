import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Card, Loading, s, Section } from "@/components/ui";
import { C } from "@/lib/theme";
import { useApi } from "@/lib/useApi";
import { SNOW_SORTS, snowInches, snowingNowText, type SnowReport, type SnowSort, sortBySnow } from "@shared/snowReportShared";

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
  const snowApi = useApi<{ report: SnowReport | null }>("/api/mountains/snow");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SnowSort>("next");

  if (!data) return <Loading error={error} />;

  const q = query.trim().toLowerCase();
  const report = snowApi.data?.report ?? null;
  const snow = new Map(report?.mountains.map((m) => [m.slug, m]));
  const shown = sortBySnow(
    data.mountains.filter((m) => !q || m.name.toLowerCase().includes(q) || m.resorts.some((r) => r.toLowerCase().includes(q))),
    snow,
    report ? sort : "name",
  );
  const snowingNow = snowingNowText(sortBySnow(data.mountains, snow, "next").filter((m) => snow.get(m.slug)?.snowingNow).map((m) => m.name));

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

        {report && (
          <View style={{ flexDirection: "row", gap: 6 }}>
            {SNOW_SORTS.map((o) => (
              <Pressable
                key={o.id}
                onPress={() => setSort(o.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: sort === o.id }}
                style={[s.chip, { backgroundColor: sort === o.id ? C.ink : C.surface }]}
              >
                <Text style={{ color: sort === o.id ? C.bg : C.inkSoft, fontSize: 13, fontWeight: "600" }}>{o.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {snowingNow && <Text style={{ color: C.inkSoft, fontSize: 13 }}>{snowingNow}</Text>}
      </View>

      <Section title={`3D Mountains (${shown.length})`}>
        <Card>
          {shown.map((m) => (
            <View key={m.slug} style={[s.row, { justifyContent: "space-between" }]}>
              <Pressable onPress={() => open3D(`/mountains/${m.slug}`, m.name)} style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
                <Ionicons name="cube-outline" size={18} color={C.accent} />
                <View style={{ flex: 1 }}>
                  <Text style={s.title} numberOfLines={1}>
                    {m.name}
                  </Text>
                  {snow.has(m.slug) && (
                    <Text style={s.sub} numberOfLines={1}>
                      <Text style={{ color: C.vert, fontWeight: "600" }}>{snowInches(snow.get(m.slug)!.next72In)}″</Text> next 3 days · {snowInches(snow.get(m.slug)!.past24In)}″ past 24h
                    </Text>
                  )}
                </View>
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
        {report && <Text style={[s.sub, { paddingHorizontal: 16, paddingTop: 8 }]}>Summit snow. Forecast data by Open-Meteo.</Text>}
      </Section>
    </ScrollView>
  );
}
