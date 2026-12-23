import { requireOptionalNativeModule } from "expo";
import * as SecureStore from "expo-secure-store";
import { useCallback, useEffect, useState } from "react";
import type { GaprThemeName } from "./theme";

/** iPhone only (modules/app-icon). Null on Android, on the web, and in builds from before it was added. */
const native = requireOptionalNativeModule<{ setIcon(name: string | null): Promise<void> }>("AppIcon");

export const canChangeIcon = native !== null;

/** Names from the withThemeIcons plugin in app.json. Swiss Paper is the app's main icon. */
const ICONS: Record<GaprThemeName, string | null> = { paper: null, obsidian: "AlpineSlate", alpenglow: "Alpenglow" };

const STORE_KEY = "gapr.matchIcon";

/** Whether the Home Screen icon follows the theme. Off until someone turns it on, since iOS shows a message on every change. */
export function useMatchIcon() {
  const [on, setOn] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!canChangeIcon) return;
    let alive = true;
    SecureStore.getItemAsync(STORE_KEY).then(
      (saved) => alive && setOn(saved === "on"),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);

  const show = useCallback(async (theme: GaprThemeName) => {
    try {
      await native?.setIcon(ICONS[theme]);
      setFailed(false);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  }, []);

  /** Turns matching on or off, and shows the theme's icon or the main one. */
  const setMatch = useCallback(
    async (next: boolean, theme: GaprThemeName) => {
      setOn(next);
      if (!(await show(next ? theme : "paper"))) return setOn(!next);
      await SecureStore.setItemAsync(STORE_KEY, next ? "on" : "off").catch(() => {});
    },
    [show],
  );

  /** Call when someone picks a theme. */
  const themePicked = useCallback((theme: GaprThemeName) => void (on && show(theme)), [on, show]);

  return { on, failed, setMatch, themePicked };
}
