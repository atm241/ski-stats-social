import { File, Paths } from "expo-file-system";
import { router } from "expo-router";
import { useState } from "react";
import { Linking, Platform, Share, Text, View } from "react-native";
import { WebView, type WebViewMessageEvent } from "react-native-webview";
import { Button } from "@/components/ui";
import { API_URL } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";

const onOurSite = (url: string) => url === API_URL || url.startsWith(`${API_URL}/`);
const isWebLogin = (url: string) => onOurSite(url) && /^\/login\/?$/.test(url.slice(API_URL.length).split(/[?#]/)[0]);

/**
 * Renders any Gapr interactive Three.js 3D page (3D Mountains, Global 3D Atlas, 3D Tour Planner,
 * 3D Fit Studio, or 3D Day Replay) directly inside mobile — native WebView on iOS/Android with
 * 60 FPS WebGL + native Share Sheet video bridge, and full-bleed iframe on Expo Web.
 */
export function Web3DView(props: { url: string; title?: string }) {
  const { ready, token } = useAuth();
  const { colors: C } = useTheme();
  if (!ready) return <View style={{ flex: 1, backgroundColor: C.bg }} />; // else the page opens signed out
  return <SitePage key={token} {...props} token={token} />; // signing in or out reloads the page
}

function SitePage({ url, title = "Gapr 3D", token }: { url: string; title?: string; token: string | null }) {
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const { name: themeName, colors: C } = useTheme();
  const syncThemeJs = `try{var t=${JSON.stringify(themeName)};localStorage.setItem("gapr-theme",t);if(t==="paper"){delete document.documentElement.dataset.theme;}else{document.documentElement.dataset.theme=t;}}catch{}true;`;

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

  // The website's own sign-in emails a link for the browser, which can't sign the app in: use the app's instead.
  const askToSignIn = () => {
    if (needsSignIn) return;
    setNeedsSignIn(true);
    router.push("/sign-in");
  };

  if (needsSignIn) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg, alignItems: "center", justifyContent: "center", gap: 14, padding: 24 }}>
        <Text style={{ color: C.inkSoft, textAlign: "center" }}>Sign in to use this.</Text>
        <Button title="Sign in" onPress={() => router.push("/sign-in")} />
      </View>
    );
  }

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
      source={{ uri: url, headers: { "X-Gapr-App": "1", ...(token ? { Authorization: `Bearer ${token}` } : {}) } }}
      style={{ flex: 1, backgroundColor: C.bg }}
      injectedJavaScriptBeforeContentLoaded={syncThemeJs}
      allowsInlineMediaPlayback
      originWhitelist={["*"]}
      onShouldStartLoadWithRequest={(req) => {
        if (req.isTopFrame === false || /^(about|blob|data):/.test(req.url)) return true;
        if (isWebLogin(req.url)) {
          askToSignIn();
          return false;
        }
        if (onOurSite(req.url)) return true;
        void Linking.openURL(req.url).catch(() => {}); // other sites open in the browser, not over the app
        return false;
      }}
      onNavigationStateChange={(nav) => {
        if (isWebLogin(nav.url)) askToSignIn(); // links within the site change page without a new request
      }}
      onMessage={onMessage}
    />
  );
}
