import { File as ExpoFile, UploadType } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import type { ApiPhoto } from "@shared/apiTypes";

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

/** Site-relative API paths (e.g. /api/avatars/…) → absolute URLs on the Gapr server. */
export const absUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : `${API_URL}${url.startsWith("/") ? "" : "/"}${url}`);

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

/** Sends a JPEG on the phone to an endpoint that takes one as the form field "file". */
async function uploadJpeg<T>(path: string, uri: string, token: string): Promise<T> {
  const url = `${API_URL}${path}`;
  const headers = { Authorization: `Bearer ${token}` };
  let status: number;
  let text: string;
  if (Platform.OS === "web") {
    const form = new FormData();
    form.append("file", new File([await (await fetch(uri)).blob()], "photo.jpg", { type: "image/jpeg" }));
    const res = await fetch(url, { method: "POST", headers, body: form });
    [status, text] = [res.status, await res.text()];
  } else {
    const res = await new ExpoFile(uri).upload(url, { httpMethod: "POST", uploadType: UploadType.MULTIPART, fieldName: "file", mimeType: "image/jpeg", sessionType: "foreground", headers });
    [status, text] = [res.status, res.body];
  }
  let body: (T & { error?: string }) | null = null;
  try {
    body = JSON.parse(text) as T & { error?: string };
  } catch {
    // not JSON: a proxy's error page
  }
  if (status < 200 || status >= 300 || !body) throw new ApiError(body?.error ?? `Upload failed (${status})`, status);
  return body;
}

/** Uploads a pre-cropped 256×256 JPEG as the caller's profile photo. */
export const uploadAvatar = (uri: string, token: string) => uploadJpeg<{ avatarUrl: string }>("/api/me/avatar", uri, token);

export const uploadDayPhoto = (dayId: string, uri: string, token: string) => uploadJpeg<ApiPhoto>(`/api/days/${dayId}/photos`, uri, token);

/** Clears the caller's profile photo so avatars fall back to their initials monogram. */
export async function deleteAvatar(token: string): Promise<{ ok: true }> {
  return api<{ ok: true }>("/api/me/avatar", { method: "DELETE", token });
}
