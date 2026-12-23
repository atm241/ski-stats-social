import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { ApiKudos } from "@shared/apiTypes";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";

/** Taps the server hasn't answered yet, so a day opened from the feed on a slow signal already shows them. */
const pending = new Map<string, { liked: boolean; count: number }>();

/**
 * One-tap kudos on a ski day, as on the website: flips straight away, then settles on the server's
 * count. Signed out it opens sign-in; your own day just shows how many you got, once you have some.
 */
export function KudosButton({ dayId, kudos }: { dayId: string; kudos: ApiKudos }) {
  const { colors: C } = useTheme();
  const { token } = useAuth();
  const [seen, setSeen] = useState(kudos);
  const [state, setState] = useState<{ liked: boolean; count: number }>(pending.get(dayId) ?? kudos);
  const seq = useRef(0);
  if (seen !== kudos) {
    // the screen fetched the day again
    setSeen(kudos);
    setState(pending.get(dayId) ?? kudos);
  }
  const label = `${state.count} kudos`;
  const mine = !!token && !kudos.canLike;
  if (mine && state.count === 0) return null;

  const toggle = async () => {
    if (!token) return router.push("/sign-in");
    const turn = ++seq.current;
    const before = state;
    const liked = !before.liked;
    const next = { liked, count: Math.max(0, before.count + (liked ? 1 : -1)) };
    setState(next);
    pending.set(dayId, next);
    try {
      const r = await api<{ liked: boolean; count: number }>(`/api/days/${dayId}/kudos`, { method: "POST", token, body: JSON.stringify({ like: liked }) });
      if (turn === seq.current) setState(r);
    } catch {
      if (turn === seq.current) setState(before);
    } finally {
      if (pending.get(dayId) === next) pending.delete(dayId);
    }
  };

  const color = state.liked ? C.speed : C.inkSoft;
  const body = (
    <>
      <Ionicons name={state.liked ? "flame" : "flame-outline"} size={16} color={color} />
      <Text style={[st.text, { color }]}>{state.count > 0 ? state.count : "Kudos"}</Text>
    </>
  );
  const pill = [st.pill, { borderColor: state.liked ? `${C.speed}66` : C.line, backgroundColor: state.liked ? `${C.speed}1a` : C.raised }];
  if (mine)
    return (
      <View style={pill} accessible accessibilityLabel={label}>
        {body}
      </View>
    );
  return (
    <Pressable
      onPress={toggle}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityState={{ selected: state.liked }}
      accessibilityLabel={`${state.liked ? "Take back kudos" : "Give kudos"}, ${label}`}
      style={({ pressed }) => [pill, pressed && { opacity: 0.6 }]}
    >
      {body}
    </Pressable>
  );
}

const st = StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 99, paddingHorizontal: 12, paddingVertical: 7 },
  text: { fontSize: 13, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
