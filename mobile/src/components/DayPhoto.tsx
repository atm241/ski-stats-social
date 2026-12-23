import Ionicons from "@expo/vector-icons/Ionicons";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { FlatList, Image, type ImageResizeMode, Modal, Pressable, ScrollView, type StyleProp, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ApiPhoto } from "@shared/apiTypes";
import { absUrl } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";

/** A ski-day photo filling its frame. Signs the request, since friends-only photos need it. */
export function DayPhoto({ photo, style, fit = "cover" }: { photo: ApiPhoto; style?: StyleProp<ViewStyle>; fit?: ImageResizeMode }) {
  const { colors: C } = useTheme();
  const { token } = useAuth();
  const [failed, setFailed] = useState(false);
  return (
    <View style={[{ overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: fit === "cover" ? C.raised : "transparent" }, style]}>
      {failed ? (
        <Ionicons name="image-outline" size={28} color={C.inkFaint} />
      ) : (
        <Image
          source={{ uri: absUrl(photo.url), headers: token ? { Authorization: `Bearer ${token}` } : undefined }}
          style={StyleSheet.absoluteFill}
          resizeMode={fit}
          onError={() => setFailed(true)}
        />
      )}
    </View>
  );
}

/** Full-screen photos: swipe between them, pinch to zoom. `action` is what you can do with the one showing. */
export function PhotoViewer({ photos, start, onClose, action }: { photos: ApiPhoto[]; start: number; onClose: () => void; action?: { label: string; onPress: (photo: ApiPhoto) => void } }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(start);
  const at = Math.min(index, photos.length - 1);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose} supportedOrientations={["portrait"]}>
      <StatusBar style="light" />
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        <FlatList
          data={photos}
          keyExtractor={(p) => p.id}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={start}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item, index: i }) => (
            <ScrollView maximumZoomScale={4} centerContent showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} style={{ width, height }}>
              <View accessible accessibilityRole="image" accessibilityLabel={`Photo ${i + 1} of ${photos.length}`}>
                <DayPhoto photo={item} fit="contain" style={{ width, height }} />
              </View>
            </ScrollView>
          )}
        />
        <View style={[st.bar, { top: insets.top + 8 }]}>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close" style={[st.round, { width: 38 }]}>
            <Ionicons name="close" size={22} color="#fff" />
          </Pressable>
          {photos.length > 1 && (
            <Text style={st.count}>
              {at + 1} of {photos.length}
            </Text>
          )}
          {action ? (
            <Pressable onPress={() => action.onPress(photos[at])} hitSlop={10} accessibilityRole="button" style={[st.round, { paddingHorizontal: 14 }]}>
              <Text style={{ color: "#fff", fontSize: 14, fontWeight: "600" }}>{action.label}</Text>
            </Pressable>
          ) : (
            <View style={{ width: 38 }} />
          )}
        </View>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  bar: { position: "absolute", left: 16, right: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  round: { height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(40,40,40,0.75)" },
  count: { color: "#fff", fontSize: 14, fontWeight: "600", fontVariant: ["tabular-nums"] },
});
