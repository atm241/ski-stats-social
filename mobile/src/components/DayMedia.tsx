import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from "react-native";
import type { ApiDayDetail, ApiPhoto } from "@shared/apiTypes";
import { DayPhoto, PhotoViewer } from "@/components/DayPhoto";
import { Button, useStyles } from "@/components/ui";
import { api, uploadDayPhoto } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { askPhotoSource, pickPhotos, prepareDayPhoto } from "@/lib/dayPhotos";
import { reportContent } from "@/lib/safety";
import { useTheme } from "@/lib/theme";

const MAX_CAPTION = 240;
const GUTTER = 16;

/** A day's caption and photos. The owner edits them in place; other people see nothing when there are none. */
export function DayMedia({ day, onChange }: { day: ApiDayDetail; onChange: () => void }) {
  const { colors: C } = useTheme();
  const { token } = useAuth();
  const { width } = useWindowDimensions();
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const photos = day.photos ?? [];
  const caption = day.caption?.trim() ?? "";
  const room = day.isMine ? Math.max(0, (day.maxPhotos ?? 0) - photos.length) : 0;
  if (!day.isMine && !caption && photos.length === 0) return null;

  const add = () =>
    askPhotoSource(async (source) => {
      try {
        const picked = await pickPhotos(source, room);
        for (const [i, asset] of picked.entries()) {
          setProgress(picked.length > 1 ? `Adding ${i + 1} of ${picked.length}` : "Adding");
          await uploadDayPhoto(day.id, await prepareDayPhoto(asset), token!);
        }
      } catch (e) {
        Alert.alert("Couldn't add that photo", e instanceof Error ? e.message : "Please try again.");
      } finally {
        setProgress(null);
        onChange(); // the ones before a failure did go up
      }
    });

  const remove = (photo: ApiPhoto) =>
    Alert.alert("Delete this photo?", undefined, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await api(`/api/days/${day.id}/photos/${photo.id}`, { method: "DELETE", token });
            setOpen(null);
            onChange();
          } catch (e) {
            Alert.alert("Couldn't delete it", e instanceof Error ? e.message : "Please try again.");
          }
        },
      },
    ]);

  // one photo fills the width; with more, the next one peeks in from the side
  const full = width - GUTTER * 2;
  const tile = photos.length === 1 ? full : Math.round(full * 0.78);
  const tall = Math.round(full * 0.66);
  const addTile = room > 0 && photos.length > 0;

  return (
    <View style={{ marginTop: 14, gap: 12 }}>
      {editing ? (
        <CaptionEditor
          day={day}
          onDone={(saved) => {
            setEditing(false);
            if (saved) onChange();
          }}
        />
      ) : caption ? (
        <Pressable
          disabled={!day.isMine}
          onPress={() => setEditing(true)}
          accessibilityRole={day.isMine ? "button" : "text"}
          accessibilityHint={day.isMine ? "Edits the caption" : undefined}
          style={{ flexDirection: "row", gap: 8, paddingHorizontal: GUTTER }}
        >
          <Text style={{ color: C.ink, fontSize: 16, lineHeight: 22, flexShrink: 1 }}>{caption}</Text>
          {day.isMine && <Ionicons name="pencil" size={13} color={C.inkFaint} style={{ marginTop: 5 }} />}
        </Pressable>
      ) : null}

      {photos.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: GUTTER, gap: 10 }}>
          {photos.map((p, i) => (
            <Pressable key={p.id} onPress={() => setOpen(i)} accessibilityRole="imagebutton" accessibilityLabel={`Photo ${i + 1} of ${photos.length}`}>
              <DayPhoto photo={p} style={{ width: tile, height: tall, borderRadius: 14 }} />
            </Pressable>
          ))}
          {addTile && (
            <Pressable
              onPress={add}
              disabled={!!progress}
              accessibilityRole="button"
              accessibilityLabel={progress ?? "Add photos"}
              style={[st.addTile, { height: tall, borderColor: C.lineStrong, backgroundColor: C.surface }]}
            >
              {progress ? <ActivityIndicator color={C.accent} /> : <Ionicons name="camera-outline" size={24} color={C.accent} />}
              <Text style={{ color: C.inkSoft, fontSize: 12, textAlign: "center" }}>{progress ?? "Add photos"}</Text>
            </Pressable>
          )}
        </ScrollView>
      )}

      {day.isMine && !editing && (!caption || (photos.length === 0 && room > 0)) && (
        <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: GUTTER }}>
          {photos.length === 0 && room > 0 && <AddButton icon="camera-outline" title={progress ?? "Add photos"} busy={!!progress} onPress={add} />}
          {!caption && <AddButton icon="pencil" title="Add a caption" onPress={() => setEditing(true)} />}
        </View>
      )}

      {open !== null && photos.length > 0 && (
        <PhotoViewer
          photos={photos}
          start={Math.min(open, photos.length - 1)}
          onClose={() => setOpen(null)}
          action={day.isMine ? { label: "Delete", onPress: remove } : token ? { label: "Report", onPress: () => reportContent(token, "day", day.id) } : undefined}
        />
      )}
    </View>
  );
}

function AddButton({ icon, title, busy, onPress }: { icon: "camera-outline" | "pencil"; title: string; busy?: boolean; onPress: () => void }) {
  const { colors: C } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      style={({ pressed }) => [st.addButton, { borderColor: C.line, backgroundColor: pressed ? C.hover : C.surface }]}
    >
      {busy ? <ActivityIndicator color={C.accent} size="small" /> : <Ionicons name={icon} size={16} color={C.accent} />}
      <Text style={{ color: C.ink, fontSize: 14, fontWeight: "500" }}>{title}</Text>
    </Pressable>
  );
}

function CaptionEditor({ day, onDone }: { day: ApiDayDetail; onDone: (saved: boolean) => void }) {
  const { colors: C } = useTheme();
  const s = useStyles();
  const { token } = useAuth();
  const [text, setText] = useState(day.caption ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/days/${day.id}`, { method: "PATCH", token, body: JSON.stringify({ caption: text.trim() || null }) });
      onDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <View style={{ gap: 8, paddingHorizontal: GUTTER }}>
      <TextInput
        autoFocus
        value={text}
        onChangeText={setText}
        maxLength={MAX_CAPTION}
        multiline
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
        onSubmitEditing={save}
        placeholder="How was it?"
        placeholderTextColor={C.inkFaint}
        accessibilityLabel="Caption"
        style={[s.input, { minHeight: 44 }]}
      />
      {error && <Text style={{ color: C.bad }}>{error}</Text>}
      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
        <Button title="Cancel" kind="ghost" onPress={() => onDone(false)} disabled={busy} />
        <Button title={busy ? "Saving…" : "Save"} onPress={save} disabled={busy} />
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  addTile: { width: 104, borderRadius: 14, borderWidth: 1, borderStyle: "dashed", alignItems: "center", justifyContent: "center", gap: 6, padding: 8 },
  addButton: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10 },
});
