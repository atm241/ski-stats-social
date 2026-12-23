import * as Application from "expo-application";
import * as Notifications from "expo-notifications";
import { useCallback, useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
import { api } from "./api";
import { useAuth } from "./auth";

/**
 * Notifications on the iPhone. The server sends them with a key for the released app, so builds run
 * from Xcode (which Apple reaches at a different address) don't offer them.
 */
const RELEASED_APP = "app.gapr.mobile";

/** "ask": iOS hasn't asked yet. "off": turned down, or switched off in iPhone Settings. */
export type PushState = "unavailable" | "ask" | "on" | "off";

if (Platform.OS === "ios") {
  // one that arrives while the app is open: a silent banner
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: true }),
  });
}

async function readState(): Promise<PushState> {
  if (Platform.OS !== "ios" || Application.applicationId !== RELEASED_APP) return "unavailable";
  if ((await Application.getIosPushNotificationServiceEnvironmentAsync()) === "development") return "unavailable";
  const { granted, status } = await Notifications.getPermissionsAsync();
  return granted ? "on" : status === "undetermined" ? "ask" : "off";
}

/** Tells the server where to reach this phone. */
async function register(token: string) {
  const device = await Notifications.getDevicePushTokenAsync();
  await api("/api/me/devices", { method: "POST", token, body: JSON.stringify({ token: device.data }) });
}

/** Whether this phone gets notifications, kept current when someone comes back from iPhone Settings. */
export function usePush() {
  const { token } = useAuth();
  const [state, setState] = useState<PushState | null>(null);

  const check = useCallback(() => {
    readState().then(setState, () => setState("unavailable"));
  }, []);
  useEffect(() => {
    check();
    const sub = AppState.addEventListener("change", (s) => s === "active" && check());
    return () => sub.remove();
  }, [check]);

  /** Shows iOS's own question. Only call it from a button that says what it's for: iOS asks once. */
  const turnOn = useCallback(async () => {
    await Notifications.requestPermissionsAsync();
    const next = await readState();
    setState(next);
    if (next === "on" && token) await register(token).catch(() => {}); // PushSync tries again when the app next opens
  }, [token]);

  return { state, turnOn };
}

/** Registers this phone when signed in, if notifications are already allowed. Never asks. */
export async function syncPush(token: string) {
  if ((await readState()) === "on") await register(token);
}

/** The number on the app's icon. */
export function setIconBadge(count: number) {
  if (Platform.OS === "ios") void Notifications.setBadgeCountAsync(count).catch(() => {});
}
