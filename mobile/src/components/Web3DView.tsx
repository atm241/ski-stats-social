import { File, Paths } from "expo-file-system";
import { Platform, Share, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";

/**
 * Renders any Gapr interactive Three.js 3D page (3D Mountains, Global 3D Atlas, 3D Tour Planner,
 * 3D Fit Studio, or 3D Day Replay) directly inside mobile — native WebView on iOS/Android with
 * 60 FPS WebGL + native Share Sheet video bridge, and full-bleed iframe on Expo Web.
 */
export function Web3DView({ url, title = "Gapr 3D" }: { url: string; title?: string }) {
  const { token } = useAuth();
  const { name: themeName, colors: C } = useTheme();
  const syncThemeJs = `try{var t=${JSON.stringify(themeName)};localStorage.setItem("gapr-theme",t);if(t==="obsidian"){delete document.documentElement.dataset.theme;}else{document.documentElement.dataset.theme=t;}}catch{}true;`;

  const onMessage = async (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as { type?: string; fileName?: string; base64?: string };
      if (msg.type !== "share-video" || !msg.fileName || !msg.base64) return;
      const safeName = msg.fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
      const file = new File(Paths.cache, safeName);
      file.write(msg.base64, { encoding: "base64" });
      await Share.share({ url: file.uri, message: "My 3D ski replay on Gapr" });
    } catch {
      // ignore malformed messages or cancelled shares
    }
  };

  if (Platform.OS === "web") {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <iframe
          src={url}
          title={title}
          style={{ width: "100%", height: "100%", border: 0, backgroundColor: C.bg }}
          allow="geolocation; clipboard-write"
        />
      </View>
    );
  }

  return (
    <WebView
      source={{ uri: url, headers: token ? { Authorization: `Bearer ${token}` } : {} }}
      style={{ flex: 1, backgroundColor: C.bg }}
      injectedJavaScriptBeforeContentLoaded={syncThemeJs}
      allowsInlineMediaPlayback
      originWhitelist={["*"]}
      onMessage={onMessage}
    />
  );
}
