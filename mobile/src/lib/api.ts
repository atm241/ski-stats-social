import { File as ExpoFile, UploadType } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * Talks to the Gapr web app's JSON API with a personal API token (the same kind the web's
 * Settings → iPhone sync issues). Resolution order:
 *   1. EXPO_PUBLIC_API_URL — explicit override (set in eas.json for preview/production builds,
 *      or in a local .env for testing against a specific host).
 *   2. Dev builds: the Mac's dev server. The iOS simulator reaches localhost directly; the web
 *      build uses the current LAN hostname so a phone/browser on the network can reach it.
 *   3. Release builds with no override: the hosted Gapr server over Tailscale.
 */
const PRODUCTION_API_URL = "https://gapr.tail365bd6.ts.net";
const devApiUrl = () =>
  Platform.OS === "web" && typeof window !== "undefined" ? `http://${window.location.hostname}:3100` : "http://localhost:3100";

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? (__DEV__ ? devApiUrl() : PRODUCTION_API_URL)).replace(/\/$/, "");

// The keychain on phones; localStorage only when the app runs in a browser for testing.
const secureItem = (key: string) => ({
  get: async () => (Platform.OS === "web" ? globalThis.localStorage?.getItem(key) ?? null : SecureStore.getItemAsync(key)),
  set: async (value: string) => (Platform.OS === "web" ? globalThis.localStorage?.setItem(key, value) : SecureStore.setItemAsync(key, value)),
  clear: async () => (Platform.OS === "web" ? globalThis.localStorage?.removeItem(key) : SecureStore.deleteItemAsync(key)),
});

export const tokenStore = secureItem("gapr.token");
/** JSON of who the token belongs to, so the app knows without a connection. */
export const meStore = secureItem("gapr.me");

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit & { token?: string | null } = {}): Promise<T> {
  const { token, ...rest } = init;
  const res = await fetch(`${API_URL}${path}`, {
    ...rest,
    headers: { ...(rest.body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...rest.headers },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((body as { error?: string }).error ?? `Request failed (${res.status})`, res.status);
  return body as T;
}

/** Uploads a pre-cropped 256×256 JPEG avatar to POST /api/me/avatar using native multipart upload. */
export async function uploadAvatar(uri: string, token: string): Promise<{ avatarUrl: string }> {
  if (Platform.OS === "web") {
    const form = new FormData();
    const blob = await (await fetch(uri)).blob();
    form.append("file", new File([blob], "avatar.jpg", { type: "image/jpeg" }));
    const res = await fetch(`${API_URL}/api/me/avatar`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError((body as { error?: string }).error ?? `Upload failed (${res.status})`, res.status);
    return body as { avatarUrl: string };
  }

  const res = await new ExpoFile(uri).upload(`${API_URL}/api/me/avatar`, {
    httpMethod: "POST",
    uploadType: UploadType.MULTIPART,
    fieldName: "file",
    mimeType: "image/jpeg",
    sessionType: "foreground",
    headers: { Authorization: `Bearer ${token}` },
  });
  let body: { avatarUrl?: string; error?: string } = {};
  try {
    body = JSON.parse(res.body) as { avatarUrl?: string; error?: string };
  } catch {
    // ignore non-JSON body
  }
  if (res.status < 200 || res.status >= 300 || !body.avatarUrl) {
    throw new ApiError(body.error ?? `Upload failed (${res.status})`, res.status);
  }
  return { avatarUrl: body.avatarUrl };
}

/** Clears the caller's profile photo so avatars fall back to their initials monogram. */
export async function deleteAvatar(token: string): Promise<{ ok: true }> {
  return api<{ ok: true }>("/api/me/avatar", { method: "DELETE", token });
}
