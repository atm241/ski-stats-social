import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { Alert, Pressable, RefreshControl, SectionList, Text, TextInput, View } from "react-native";
import type { ApiFavorites } from "@shared/apiTypes";
import { mountainGroups, type MountainSnow, readMountain, readReport, type SentReport, SNOW_SORTS, type SnowDay, snowInches, snowingNowText, type SnowSort, sortBySnow, weekday } from "@shared/snowReportShared";
import { Card, Loading, useStyles } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { openForecast, openMountain } from "@/lib/mountains";
import { useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

interface MountainEntry {
  slug: string;
  name: string;
  resorts: string[];
  /** Missing from a site older than this app. */
  region?: string;
}

/** Your favorites with their forecast day by day, then every other mountain by region or by snow. */
export default function MountainsTab() {
  const { colors: C } = useTheme();
  const s = useStyles();
  const { token } = useAuth();
  const { data, error } = useApi<{ mountains: MountainEntry[] }>("/api/mountains");
  const snowApi = useApi<{ report: SentReport | null }>("/api/mountains/snow");
  const { favorites, suggested, available: canStar, toggle, refresh } = useFavorites();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SnowSort>("region");

  // a star may have changed on the mountain's own page, which is part of the website
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (opened.current) refresh();
      opened.current = true;
    }, [refresh]),
  );

  const sent = snowApi.data?.report ?? null;
  const report = useMemo(() => sent && readReport(sent), [sent]);
  const snow = useMemo(() => new Map(report?.mountains.map((m) => [m.slug, m])), [report]);
  const mountains = useMemo(() => data?.mountains.map(readMountain), [data]);
  if (!mountains) return <Loading error={error} />;

  const q = query.trim().toLowerCase();
  const starred = new Set(favorites);
  const sorts = SNOW_SORTS.filter((o) => o.id !== "week" || report?.mountains.some((m) => m.days.length));
  const groups = mountainGroups(
    mountains.filter((m) => !q || m.name.toLowerCase().includes(q) || m.region.toLowerCase().includes(q) || m.resorts.some((r) => r.toLowerCase().includes(q))),
    { snow, sort: report ? sort : "region", favorites: starred, searching: !!q },
  );
  const snowingNow = snowingNowText(sortBySnow(mountains, snow, "next").filter((m) => snow.get(m.slug)?.snowingNow).map((m) => m.name));

  return (
    <SectionList
      style={s.screen}
      contentContainerStyle={{ paddingBottom: 32 }}
      keyboardShouldPersistTaps="handled"
      stickySectionHeadersEnabled={false}
      sections={groups.map((g) => ({ title: g.title, data: g.mountains }))}
      keyExtractor={(m) => m.slug}
      refreshControl={
        <RefreshControl
          refreshing={snowApi.loading && !!snowApi.data}
          onRefresh={() => {
            snowApi.reload();
            refresh();
          }}
          tintColor={C.accent}
        />
      }
      renderSectionHeader={({ section }) => <Text style={[s.sectionTitle, { fontSize: 17, paddingHorizontal: 16, paddingTop: 22, paddingBottom: 8 }]}>{section.title}</Text>}
      renderItem={({ item, index, section }) => (
        <MountainRow mountain={item} snow={snow.get(item.slug)} week={sort === "week"} starred={starred.has(item.slug)} onStar={canStar ? () => (token ? void toggle(item.slug) : router.push("/sign-in")) : undefined} first={index === 0} last={index === section.data.length - 1} />
      )}
      ListHeaderComponent={
        <View style={{ paddingTop: 12, gap: 10 }}>
          <View style={{ paddingHorizontal: 16, gap: 10 }}>
            <TextInput value={query} onChangeText={setQuery} placeholder={`Search ${mountains.length} mountains`} placeholderTextColor={C.inkFaint} style={s.input} />
            {report && (
              <View style={{ flexDirection: "row", gap: 6 }}>
                {sorts.map((o) => (
                  <Pressable
                    key={o.id}
                    onPress={() => setSort(o.id)}
                    accessibilityRole="button"
                    accessibilityLabel={o.long}
                    accessibilityState={{ selected: sort === o.id }}
                    style={[s.chip, { backgroundColor: sort === o.id ? C.hover : "transparent" }]}
                  >
                    <Text style={{ color: sort === o.id ? C.ink : C.inkSoft, fontSize: 13, fontWeight: "600" }}>{o.label}</Text>
                  </Pressable>
                ))}
              </View>
            )}
            {snowingNow && <Text style={{ color: C.inkSoft, fontSize: 13 }}>{snowingNow}</Text>}
          </View>
          {canStar && !favorites.length && !q && (
            <Card style={{ padding: 16, gap: 12 }}>
              <Text style={{ color: C.inkSoft, fontSize: 14, lineHeight: 20 }}>Star the mountains you ski to keep them at the top and hear when a big storm is coming.</Text>
              {suggested.length > 0 && (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {suggested.map((slug) => {
                    const m = mountains.find((x) => x.slug === slug);
                    return (
                      m && (
                        <Pressable
                          key={slug}
                          onPress={() => void toggle(slug)}
                          accessibilityRole="button"
                          accessibilityLabel={`Add ${m.name} to favorites`}
                          style={({ pressed }) => [s.chip, { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, borderWidth: 1, borderColor: C.lineStrong, backgroundColor: C.raised, opacity: pressed ? 0.6 : 1 }]}
                        >
                          <Ionicons name="add" size={16} color={C.ink} />
                          <Text style={{ color: C.ink, fontSize: 14, fontWeight: "600" }}>{m.name}</Text>
                        </Pressable>
                      )
                    );
                  })}
                </View>
              )}
            </Card>
          )}
        </View>
      }
      ListEmptyComponent={<Text style={{ padding: 16, color: C.inkSoft, textAlign: "center" }}>No match here. Try Explore anywhere else, below.</Text>}
      ListFooterComponent={
        <View>
          {report && <Text style={[s.sub, { paddingHorizontal: 16, paddingTop: 10 }]}>Summit snow. Each day runs from 6am to 6am the next morning. Weather data by Open-Meteo.</Text>}
          <Card style={{ marginTop: 22 }}>
            <Pressable
              onPress={() => router.push({ pathname: "/web3d", params: { path: "/explore", title: "Explore anywhere" } })}
              accessibilityRole="button"
              style={({ pressed }) => [s.row, { borderBottomWidth: 0 }, pressed && { backgroundColor: C.raised }]}
            >
              <Ionicons name="globe-outline" size={18} color={C.accent} />
              <View style={{ flex: 1 }}>
                <Text style={s.title}>Explore anywhere else</Text>
                <Text style={s.sub}>4,900+ resorts and backcountry terrain in 3D</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={C.inkFaint} />
            </Pressable>
          </Card>
        </View>
      }
    />
  );
}

/** Stars that change as soon as they're tapped, and change back if they couldn't be saved. */
function useFavorites() {
  const { token } = useAuth();
  const { data, error, refresh } = useApi<ApiFavorites>(token ? "/api/mountains/favorites" : null);
  const [seen, setSeen] = useState(data);
  const [favorites, setFavorites] = useState<string[]>([]);
  if (seen !== data) {
    setSeen(data);
    setFavorites(data?.favorites ?? []);
  }
  const set = (slug: string, on: boolean) => setFavorites((list) => (on ? [...list.filter((x) => x !== slug), slug] : list.filter((x) => x !== slug)));
  const toggle = async (slug: string) => {
    const favorite = !favorites.includes(slug);
    set(slug, favorite);
    try {
      await api("/api/mountains/favorites", { method: "POST", token, body: JSON.stringify({ mountain: slug, favorite }) });
    } catch (e) {
      set(slug, !favorite);
      Alert.alert("Couldn't save that", e instanceof Error ? e.message : String(e));
    }
  };
  // no stars while they can't be loaded, such as from a site older than this app
  const available = !token || !!data || !error;
  return { available, favorites: token ? favorites : [], suggested: token ? (data?.suggested ?? []) : [], toggle, refresh };
}

function MountainRow({ mountain: m, snow, week, starred, onStar, first, last }: { mountain: MountainEntry; snow: MountainSnow | undefined; week: boolean; starred: boolean; onStar?: () => void; first: boolean; last: boolean }) {
  const { colors: C } = useTheme();
  const s = useStyles();
  const ahead = (week ? snow?.next7dIn : snow?.next72In) ?? null;
  const edge = {
    borderTopWidth: first ? 1 : 0,
    borderBottomWidth: last ? 1 : 0,
    borderTopLeftRadius: first ? 14 : 0,
    borderTopRightRadius: first ? 14 : 0,
    borderBottomLeftRadius: last ? 14 : 0,
    borderBottomRightRadius: last ? 14 : 0,
  };
  return (
    <View style={[{ marginHorizontal: 16, backgroundColor: C.surface, borderColor: C.line, borderLeftWidth: 1, borderRightWidth: 1, overflow: "hidden" }, edge]}>
      <View style={{ borderTopWidth: first ? 0 : 1, borderTopColor: C.line, flexDirection: "row", alignItems: "flex-start" }}>
        {/* beside the row's button, not inside it, so VoiceOver can reach it */}
        {onStar && <Pressable onPress={onStar} accessibilityRole="button" accessibilityState={{ selected: starred }} accessibilityLabel={`Favorite ${m.name}`} style={({ pressed }) => ({ width: 46, height: 48, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
          <Ionicons name={starred ? "star" : "star-outline"} size={20} color={starred ? C.accent : C.inkFaint} />
        </Pressable>}
        <Pressable
          onPress={() => (snow ? openForecast(m.slug, m.name) : openMountain(m.slug, m.name))}
          accessibilityRole="button"
          accessibilityLabel={[m.name, snow && `${snowInches(ahead)} inches in the next ${week ? 7 : 3} days`, snow && `${snowInches(snow.past24In)} in the past 24 hours`].filter(Boolean).join(", ")}
          style={({ pressed }) => ({ flex: 1, minHeight: 48, paddingTop: 13, paddingBottom: 13, paddingLeft: onStar ? 0 : 14, paddingRight: 14, gap: 10, opacity: pressed ? 0.6 : 1 })}
        >
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 10, rowGap: 3 }}>
            <Text style={[s.title, { flexGrow: 1 }]}>
              {m.name}
            </Text>
            {snow && (
              <Text style={{ color: C.inkSoft, fontSize: 12, fontVariant: ["tabular-nums"] }}>
                <Text style={{ color: C.ink, fontWeight: "600" }}>{snowInches(snow.past24In)}″</Text> past 24h   <Text style={{ color: (ahead ?? 0) > 0.05 ? C.vert : C.inkSoft, fontWeight: "600" }}>{snowInches(ahead)}″</Text> {week ? "7 days" : "3 days"}
              </Text>
            )}
          </View>
          {!!snow?.days.length && <SnowDays days={snow.days} />}
        </Pressable>
      </View>
    </View>
  );
}

/** A bar this tall is a big day, inches; anything more fills the bar too. */
const FULL_BAR_IN = 12;

function SnowDays({ days }: { days: SnowDay[] }) {
  const { colors: C } = useTheme();
  return (
    <View style={{ flexDirection: "row", gap: 4 }}>
      {days.map((d, i) => {
        const snow = d.snowIn ?? 0;
        return (
          <View key={d.date} style={{ flex: 1, alignItems: "center" }}>
            <Text style={{ color: C.inkSoft, fontSize: 12 }} numberOfLines={1}>
              {i === 0 ? "Today" : weekday(d.date).slice(0, 3)}
            </Text>
            <View style={{ height: 26, width: "100%", maxWidth: 34, marginTop: 4, justifyContent: "flex-end", borderBottomWidth: 1, borderBottomColor: C.line }}>
              {snow > 0.05 && <View style={{ height: Math.max(2, Math.min(25, (snow / FULL_BAR_IN) * 25)), backgroundColor: C.vert, borderTopLeftRadius: 2, borderTopRightRadius: 2 }} />}
            </View>
            <Text style={{ color: snow >= 0.5 ? C.ink : C.inkSoft, fontSize: 13, fontWeight: snow >= 0.5 ? "600" : "400", marginTop: 3, fontVariant: ["tabular-nums"] }}>{snowInches(d.snowIn)}″</Text>
          </View>
        );
      })}
    </View>
  );
}
