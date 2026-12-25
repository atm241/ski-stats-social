import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { AppState } from "react-native";
import type { ApiUser } from "@shared/apiTypes";
import { api, ApiError, meStore, tokenStore } from "./api";

type Me = Pick<ApiUser, "username" | "displayName">;
interface Auth {
  ready: boolean;
  token: string | null;
  me: Me | null;
  signIn: (token: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** After changing your name: what the server saved. */
  saveMe: (me: Me) => Promise<void>;
}

const AuthContext = createContext<Auth | null>(null);

async function savedMe(): Promise<Me | null> {
  try {
    return JSON.parse((await meStore.get()) ?? "null") as Me | null;
  } catch {
    return null;
  }
}

/**
 * Holds the API token and who it belongs to. Only the server refusing the token signs you out: with no
 * signal the saved sign-in is used as is, and checked again when the app next opens.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);

  const forget = useCallback(async () => {
    await Promise.all([tokenStore.clear(), meStore.clear()]);
    setToken(null);
    setMe(null);
  }, []);

  /** Asks the server who the saved token belongs to. */
  const verify = useCallback(async () => {
    const t = await tokenStore.get();
    if (!t) return;
    // iOS can start the app in the background while the phone is locked, when the keychain can't be read: catch up now.
    const known = await savedMe();
    setToken(t);
    setMe((current) => current ?? known);
    const stillCurrent = async () => (await tokenStore.get()) === t; // you may have signed out or switched while waiting
    try {
      const { username, displayName } = await api<Me>("/api/me", { token: t });
      if (!(await stillCurrent())) return;
      await meStore.set(JSON.stringify({ username, displayName }));
      setMe({ username, displayName });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401 && (await stillCurrent())) await forget();
    }
  }, [forget]);

  useEffect(() => {
    void (async () => {
      const t = await tokenStore.get().catch(() => null);
      const known = t ? await savedMe() : null;
      setToken(t);
      setMe(known);
      if (known || !t) setReady(true); // don't make the app wait on a weak connection
      await verify().catch(() => {});
      setReady(true);
    })();
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") void verify().catch(() => {});
    });
    return () => sub.remove();
  }, [verify]);

  const signIn = useCallback(
    async (t: string) => {
      await meStore.clear();
      await tokenStore.set(t);
      setMe(null);
      setToken(t);
      await verify();
    },
    [verify],
  );
  const signOut = useCallback(async () => {
    const t = await tokenStore.get();
    if (t) await api("/api/auth/sign-out", { method: "POST", token: t }).catch(() => {}); // revoke it server-side too
    await forget();
  }, [forget]);

  const saveMe = useCallback(async ({ username, displayName }: Me) => {
    setMe({ username, displayName });
    await meStore.set(JSON.stringify({ username, displayName })).catch(() => {}); // asked for again next time the app opens
  }, []);

  return <AuthContext.Provider value={{ ready, token, me, signIn, signOut, saveMe }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth outside AuthProvider");
  return ctx;
}
