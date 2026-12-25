import { router } from "expo-router";
import { useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, type ScrollViewInstance, Text, TextInput, View } from "react-native";
import type { ApiSkiPlans } from "@shared/apiTypes";
import { goingText, localToday, nextWeekendDay, planDates, planDayLabel, type PlanPlace, plansByDay, planSnow } from "@shared/skiPlansShared";
import { Faces } from "@/components/PlansStrip";
import { Button, Card, Loading, Section, useStyles } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

const MATCHES = 6;

/** Mark the days you're skiing, and see where your friends will be. */
export default function PlansScreen() {
  const { colors: C } = useTheme();
  const s = useStyles();
  const { ready, token } = useAuth();
  const { data: loaded, error: loadError, loading, reload } = useApi<ApiSkiPlans>(token ? "/api/plans" : null);
  // what the last change answered with, until the next load
  const [changed, setChanged] = useState<{ over: ApiSkiPlans | null; data: ApiSkiPlans } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [slug, setSlug] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const dayStrip = useRef<ScrollViewInstance>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (ready && !token)
    return (
      <View style={[s.center, { gap: 16 }]}>
        <Text style={{ color: C.inkSoft, textAlign: "center" }}>Sign in to see where your friends are skiing.</Text>
        <Button title="Sign in" onPress={() => router.push("/sign-in")} />
      </View>
    );
  const data = changed && changed.over === loaded ? changed.data : loaded;
  if (!data) return <Loading error={loadError} />;

  const today = localToday();
  const date = picked && picked >= today ? picked : nextWeekendDay(today);
  const bySlug = new Map(data.mountains.map((m) => [m.slug, m]));
  const chosen = bySlug.get(slug ?? data.usual[0] ?? "");
  const usual = data.usual.flatMap((x) => bySlug.get(x) ?? []);
  const term = q.trim().toLowerCase();
  const matches = term ? data.mountains.filter((m) => m.name.toLowerCase().includes(term)).slice(0, MATCHES) : [];
  // the usual ones, plus the one picked by searching
  const chips = chosen && !usual.includes(chosen) ? [chosen, ...usual] : usual;
  const mineThen = data.plans.find((p) => p.mine && p.date === date);
  const already = !!chosen && mineThen?.mountain === chosen.slug;
  const snow = chosen && planSnow(chosen.snow, date, today);
  const days = plansByDay(data, today);

  const send = async (method: "POST" | "DELETE", body: { date: string; mountain?: string }) => {
    setBusy(true);
    setError(null);
    try {
      setChanged({ over: loaded, data: await api<ApiSkiPlans>("/api/plans", { method, token, body: JSON.stringify(body) }) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const chip = (key: string, label: string, on: boolean, onPress: () => void) => (
    <Pressable
      key={key}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={{ minHeight: 44, justifyContent: "center", borderRadius: 99, borderWidth: 1, paddingHorizontal: 16, borderColor: on ? C.accent : C.line, backgroundColor: on ? `${C.accent}22` : C.surface }}
    >
      <Text style={{ color: on ? C.accent : C.ink, fontSize: 14, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollView
      style={s.screen}
      contentContainerStyle={{ paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={C.accent} />}
    >
      <ScrollView ref={dayStrip} horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, gap: 8 }}>
        {planDates(today).map((d) => (
          // early in the week, Saturday starts off the edge of the screen
          <View key={d} onLayout={d === date && !picked ? (e) => dayStrip.current?.scrollTo({ x: Math.max(0, e.nativeEvent.layout.x - 120), animated: false }) : undefined}>
            {chip(d, planDayLabel(d, today), d === date, () => setPicked(d))}
          </View>
        ))}
      </ScrollView>
      <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 12 }}>
        {chips.length > 0 && !term && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{chips.map((m) => chip(m.slug, m.name, m === chosen, () => setSlug(m.slug)))}</View>}
        <TextInput value={q} onChangeText={setQ} placeholder={chips.length ? "Search other mountains" : "Which mountain?"} accessibilityLabel="Search mountains" placeholderTextColor={C.inkFaint} autoCorrect={false} style={s.input} />
        {term.length > 0 && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {matches.map((m) =>
              chip(m.slug, m.name, m === chosen, () => {
                setSlug(m.slug);
                setQ("");
              }),
            )}
            {!matches.length && <Text style={{ color: C.inkSoft, fontSize: 14 }}>No mountain by that name.</Text>}
          </View>
        )}
        {chosen && (
          <Text style={{ color: C.inkSoft, fontSize: 14, lineHeight: 20 }}>
            {snow ? <Text style={{ color: C.ink }}>{snow}. </Text> : "No forecast that far ahead yet. "}
            {mineThen && !already ? `This replaces ${bySlug.get(mineThen.mountain)?.name ?? "your other plan"} that day.` : "Only your friends can see it."}
          </Text>
        )}
        <Button title={already ? "You’re going" : "I’m going"} disabled={busy || !chosen || already} onPress={() => chosen && void send("POST", { date, mountain: chosen.slug })} />
        {error && (
          <Text accessibilityRole="alert" style={{ color: C.bad, fontSize: 14 }}>
            {error}
          </Text>
        )}
      </View>

      {days.map((day) => (
        <Section key={day.date} title={planDayLabel(day.date, today)}>
          <Card>
            {day.places.map((p, i) => (
              <PlaceRow
                key={p.slug}
                place={p}
                when={planDayLabel(day.date, today)}
                last={i === day.places.length - 1}
                busy={busy}
                onPress={() => void (p.mine ? send("DELETE", { date: day.date }) : send("POST", { date: day.date, mountain: p.slug }))}
              />
            ))}
          </Card>
        </Section>
      ))}

      <View style={{ paddingHorizontal: 16, paddingTop: 22, gap: 12 }}>
        {days.length === 0 && <Text style={{ color: C.inkSoft, fontSize: 14, lineHeight: 20 }}>{data.friends ? "Nobody has marked a day yet. Be the first." : "Your friends’ days show up here once you’ve added some friends."}</Text>}
        {data.friends === 0 && <Button title="Find friends" kind="ghost" onPress={() => router.push("/people")} />}
        <Pressable onPress={() => router.push({ pathname: "/web3d", params: { path: "/trips/plan", title: "Plan a trip" } })} accessibilityRole="button" style={{ minHeight: 44, justifyContent: "center" }}>
          <Text style={{ color: C.inkSoft, fontSize: 14 }}>
            Can’t agree on where to go? <Text style={{ color: C.accent, fontWeight: "600" }}>Start a trip vote</Text>
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function PlaceRow({ place: p, when, last, busy, onPress }: { place: PlanPlace; when: string; last: boolean; busy: boolean; onPress: () => void }) {
  const { colors: C } = useTheme();
  const s = useStyles();
  return (
    <View style={[s.row, last && { borderBottomWidth: 0 }]}>
      <Pressable
        onPress={() => router.push({ pathname: "/web3d", params: { path: `/mountains/${p.slug}`, title: p.name } })}
        accessibilityRole="button"
        style={{ flexDirection: "row", alignItems: "center", gap: 12, flex: 1, minWidth: 0 }}
      >
        <Faces people={p.people} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title} numberOfLines={1}>
            {p.name}
          </Text>
          <Text style={[s.sub, { fontSize: 13 }]}>{goingText(p)}</Text>
          {p.snow && <Text style={s.sub}>{p.snow}</Text>}
        </View>
      </Pressable>
      <Pressable
        onPress={onPress}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={`${p.mine ? "Not going to" : "Join at"} ${p.name}, ${when}`}
        style={({ pressed }) => [s.chip, { minHeight: 44, backgroundColor: C.raised, borderWidth: 1, borderColor: C.lineStrong }, (pressed || busy) && { opacity: 0.6 }]}
      >
        <Text style={{ color: C.ink, fontWeight: "600" }}>{p.mine ? "Not going" : "Join"}</Text>
      </Pressable>
    </View>
  );
}
