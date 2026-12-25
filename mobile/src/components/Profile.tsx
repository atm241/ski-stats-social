import Ionicons from "@expo/vector-icons/Ionicons";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { router, useFocusEffect } from "expo-router";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ActionSheetIOS, ActivityIndicator, Alert, Platform, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import type { ApiProfile } from "@shared/apiTypes";
import { feet } from "@shared/format";
import { Avatar, Card, DayRow, Loading, Section, Stat, useStyles } from "@/components/ui";
import { deleteAvatar, uploadAvatar } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { seasonLabel, useTheme } from "@/lib/theme";
import { useApi } from "@/lib/useApi";

const AVATAR_PX = 256;

async function prepareAvatarJpeg(asset: ImagePicker.ImagePickerAsset): Promise<string> {
  const ctx = ImageManipulator.manipulate(asset.uri);
  const w = asset.width ?? 0;
  const h = asset.height ?? 0;
  if (w > 0 && h > 0 && Math.abs(w - h) > 2) {
    const side = Math.min(w, h);
    ctx.crop({ originX: Math.floor((w - side) / 2), originY: Math.floor((h - side) / 2), width: side, height: side });
  }
  ctx.resize({ width: AVATAR_PX, height: AVATAR_PX });
  const rendered = await ctx.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
  return saved.uri;
}

/** A skier's season, lifetime, runs-skied progress per mountain, and days. */
export function ProfileView({ username, editable = false, links, footer }: { username: string; editable?: boolean; links?: ReactNode; footer?: ReactNode }) {
  const { colors: C } = useTheme();
  const { token, me } = useAuth();
  const s = useStyles();
  const { data, error, loading, reload, refresh } = useApi<ApiProfile>(`/api/users/${encodeURIComponent(username)}`);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarOverride, setAvatarOverride] = useState<string | null | undefined>(undefined);

  // back from bringing in past days: show them
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (opened.current && editable) refresh();
      opened.current = true;
    }, [refresh, editable]),
  );

  useEffect(() => {
    setAvatarOverride(undefined);
  }, [username, data?.user.avatarUrl]);

  if (!data) return <Loading error={error} />;

  const currentAvatarUrl = avatarOverride !== undefined ? avatarOverride : data.user.avatarUrl;
  const displayUser = { ...data.user, ...(editable && me ? { displayName: me.displayName } : {}), avatarUrl: currentAvatarUrl };

  const pickAndUpload = async (source: "library" | "camera") => {
    if (!token || avatarBusy) return;
    try {
      if (source === "camera") {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert("Camera access needed", "Allow camera access in iOS Settings to take a profile photo.");
          return;
        }
      } else {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert("Photos access needed", "Allow photo library access in iOS Settings to pick a profile photo.");
          return;
        }
      }

      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.9 };
      const picked = source === "camera" ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (picked.canceled || !picked.assets?.[0]) return;

      setAvatarBusy(true);
      const jpegUri = await prepareAvatarJpeg(picked.assets[0]);
      const { avatarUrl } = await uploadAvatar(jpegUri, token);
      setAvatarOverride(avatarUrl);
      reload();
    } catch (e) {
      Alert.alert("Couldn't update photo", e instanceof Error ? e.message : "Please try another image.");
    } finally {
      setAvatarBusy(false);
    }
  };

  const removePhoto = async () => {
    if (!token || avatarBusy) return;
    setAvatarBusy(true);
    try {
      await deleteAvatar(token);
      setAvatarOverride(null);
      reload();
    } catch (e) {
      Alert.alert("Couldn't remove photo", e instanceof Error ? e.message : "Please try again.");
    } finally {
      setAvatarBusy(false);
    }
  };

  const openAvatarMenu = () => {
    if (!editable || avatarBusy) return;
    const hasPhoto = Boolean(currentAvatarUrl);
    if (Platform.OS === "ios") {
      const options = hasPhoto ? ["Choose from Library", "Take Photo", "Remove Photo", "Cancel"] : ["Choose from Library", "Take Photo", "Cancel"];
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options,
          cancelButtonIndex: options.length - 1,
          destructiveButtonIndex: hasPhoto ? 2 : undefined,
          title: "Profile photo",
        },
        (idx) => {
          if (idx === 0) void pickAndUpload("library");
          else if (idx === 1) void pickAndUpload("camera");
          else if (hasPhoto && idx === 2) void removePhoto();
        },
      );
      return;
    }
    Alert.alert("Profile photo", undefined, [
      { text: "Choose from Library", onPress: () => void pickAndUpload("library") },
      { text: "Take Photo", onPress: () => void pickAndUpload("camera") },
      ...(hasPhoto ? [{ text: "Remove Photo", style: "destructive" as const, onPress: () => void removePhoto() }] : []),
      { text: "Cancel", style: "cancel" },
    ]);
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={reload} tintColor={C.accent} />}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14, padding: 16 }}>
        {editable ? (
          <Pressable
            onPress={openAvatarMenu}
            disabled={avatarBusy}
            accessibilityRole="button"
            accessibilityLabel={currentAvatarUrl ? "Change profile photo" : "Add profile photo"}
            style={({ pressed }) => ({ position: "relative", opacity: pressed ? 0.8 : 1 })}
          >
            <Avatar user={displayUser} size={64} />
            {avatarBusy ? (
              <View style={{ position: "absolute", inset: 0, borderRadius: 32, backgroundColor: "rgba(0,0,0,0.45)", alignItems: "center", justifyContent: "center" }}>
                <ActivityIndicator color="#fff" size="small" />
              </View>
            ) : (
              <View
                style={{
                  position: "absolute",
                  right: -2,
                  bottom: -2,
                  width: 24,
                  height: 24,
                  borderRadius: 12,
                  backgroundColor: C.accent,
                  borderWidth: 2,
                  borderColor: C.bg,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Ionicons name="camera" size={12} color={C.bg} />
              </View>
            )}
          </Pressable>
        ) : (
          <Avatar user={displayUser} size={56} />
        )}
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.ink, fontSize: 24, fontWeight: "600" }}>{editable && me ? me.displayName : data.user.displayName}</Text>
          <Text style={{ color: C.inkSoft, fontSize: 13, marginTop: 2 }}>
            @{data.user.username} · {data.followers} {data.followers === 1 ? "follower" : "followers"} · {data.followingCount} following
          </Text>
          {editable && (
            <View style={{ flexDirection: "row", gap: 16, marginTop: 6 }}>
              <Pressable onPress={() => router.push("/names")} hitSlop={8} accessibilityRole="button">
                <Text style={{ color: C.accent, fontSize: 13, fontWeight: "600" }}>Edit name</Text>
              </Pressable>
              <Pressable onPress={openAvatarMenu} disabled={avatarBusy} hitSlop={8} accessibilityRole="button">
                <Text style={{ color: C.accent, fontSize: 13, fontWeight: "600" }}>{avatarBusy ? "Updating photo…" : currentAvatarUrl ? "Change photo" : "Add photo"}</Text>
              </Pressable>
            </View>
          )}
          {data.kit && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 }}>
              <Text style={{ color: C.inkSoft, fontSize: 12, fontWeight: "600" }}>
                {data.kit.style === "snowboard" ? `Board (${data.kit.stance})` : "Skier"} · {data.kit.headgear}
              </Text>
              {[data.kit.jacket, data.kit.pants, data.kit.headgearColor, data.kit.goggles, data.kit.boardBase].map((hex, idx) => (
                <View key={idx} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: hex, borderWidth: 0.5, borderColor: "rgba(255,255,255,0.25)" }} />
              ))}
            </View>
          )}
        </View>
      </View>

      <Card style={{ paddingHorizontal: 16, paddingVertical: 6 }}>
        <Text style={{ color: C.inkSoft, fontSize: 13, fontWeight: "600", marginTop: 8 }}>{seasonLabel(data.season.key)} season</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          <Stat label="Vertical" value={feet(data.season.verticalM)} unit="ft" />
          <Stat label="Days" value={String(data.season.days)} />
          <Stat label="Resorts" value={String(data.season.resorts)} />
        </View>
        <Text style={{ color: C.inkSoft, fontSize: 12, paddingBottom: 10 }}>
          Lifetime {feet(data.lifetime.verticalM)} ft over {data.lifetime.days} days
        </Text>
      </Card>

      {links}

      {data.trips.length > 0 && (
        <Section title="Trip chapters" right={<Text style={{ color: C.inkFaint, fontSize: 12 }}>{data.trips.length}</Text>}>
          <Card>
            {data.trips.slice(0, 6).map((tr) => (
              <Pressable key={tr.id} onPress={() => router.push({ pathname: "/trip/[id]", params: { id: tr.id } })} style={s.row}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.title} numberOfLines={1}>
                    {tr.title}
                  </Text>
                  <Text style={s.sub}>
                    {tr.dayCount} {tr.dayCount === 1 ? "day" : "days"} · {tr.runCount} runs
                  </Text>
                </View>
                <Text style={{ color: C.vert, fontWeight: "600", fontVariant: ["tabular-nums"] }}>+{feet(tr.verticalM)} ft</Text>
              </Pressable>
            ))}
          </Card>
        </Section>
      )}

      {data.completions.length > 0 && (
        <Section title="Runs skied" right={<Text style={{ color: C.inkFaint, fontSize: 12 }}>all seasons</Text>}>
          <Card>
            {data.completions.map((c) => (
              <View key={c.slug} style={{ paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: C.line }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", marginBottom: 6 }}>
                  <Text style={{ color: C.ink, fontSize: 14 }}>{c.name}</Text>
                  <Text style={{ color: C.inkSoft, fontSize: 13, fontVariant: ["tabular-nums"] }}>
                    {c.skied} of {c.total} · {Math.round((c.skied / c.total) * 100)}%
                  </Text>
                </View>
                <View style={{ height: 5, borderRadius: 3, backgroundColor: C.hover, overflow: "hidden" }}>
                  <View style={{ width: `${(c.skied / c.total) * 100}%`, height: "100%", backgroundColor: C.accent, borderRadius: 3 }} />
                </View>
              </View>
            ))}
          </Card>
        </Section>
      )}

      <Section
        title="Days"
        right={
          editable ? (
            <Pressable onPress={() => router.push("/import")} hitSlop={12} accessibilityRole="button">
              <Text style={{ color: C.accent, fontSize: 13, fontWeight: "600" }}>Bring in past days</Text>
            </Pressable>
          ) : (
            <Text style={{ color: C.inkFaint, fontSize: 12 }}>{data.days.length}</Text>
          )
        }
      >
        <View style={{ borderTopWidth: 0.5, borderTopColor: C.line }}>
          {data.days.map((d) => (
            <DayRow key={d.id} day={d} showUser={false} />
          ))}
        </View>
      </Section>
      {footer}
    </ScrollView>
  );
}
