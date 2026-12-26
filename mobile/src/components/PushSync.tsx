import * as Notifications from "expo-notifications";
import { type Href, router } from "expo-router";
import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import { useAuth } from "@/lib/auth";
import { openForecast, openOpenings } from "@/lib/mountains";
import { setIconBadge, syncPush } from "@/lib/push";

/** Keeps this phone registered for notifications while signed in, and opens what a tapped one is about. */
export function PushSync() {
  return Platform.OS === "ios" ? <IosPushSync /> : null;
}

function IosPushSync() {
  const { ready, token } = useAuth();

  useEffect(() => {
    if (!ready) return;
    if (!token) return setIconBadge(0);
    const sync = () => void syncPush(token).catch(() => {}); // no signal: again next time the app opens
    if (AppState.currentState === "active") sync();
    const sub = AppState.addEventListener("change", (state) => state === "active" && sync());
    return () => sub.remove();
  }, [ready, token]);

  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!ready || !response) return;
    const url = response.notification.request.content.data?.url;
    Notifications.clearLastNotificationResponse();
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER || typeof url !== "string") return;
    const [, mountain, openings] = url.match(/^\/mountain\/([\w-]+)(\/openings)?$/) ?? [];
    if (mountain) (openings ? openOpenings : openForecast)(mountain);
    else if (/^\/(day|u)\/[\w-]+$/.test(url)) router.push(url as Href);
  }, [ready, response]);

  return null;
}
