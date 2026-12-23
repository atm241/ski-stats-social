import "server-only";
import { createPrivateKey, type KeyObject, sign } from "node:crypto";
import { type ClientHttp2Session, connect } from "node:http2";

/**
 * Sends iPhone notifications straight to Apple (free, no service in between). Needs a production
 * push key from the Apple developer account in APNS_KEY, APNS_KEY_ID and APNS_TEAM_ID; without them
 * nothing is sent and the app doesn't offer to turn notifications on.
 */

/** The app from TestFlight and the App Store. Builds under another name can't be reached with its key. */
const TOPIC = "app.gapr.mobile";
/** Apple refuses tokens older than an hour, and new ones more often than every 20 minutes. */
const JWT_MS = 45 * 60_000;
const TIMEOUT_MS = 10_000;
const EXPIRES_S = 86_400;

export interface PushMessage {
  /** Sending the same id twice shows one notification. */
  id: string;
  title: string;
  body: string | null;
  /** Unread count for the app icon. */
  badge: number;
  /** iOS stacks notifications with the same thread. */
  thread: string;
  /** Where a tap goes in the app. */
  url: string;
  sound: boolean;
  /** Goes to the notification list without lighting up the screen. */
  passive: boolean;
}

let parsed: { from: string; key: KeyObject | null } | undefined;
/** The key from APNS_KEY: the .p8 file's text, or that text in base64 so it fits on one line. */
function signingKey(): KeyObject | null {
  const from = process.env.APNS_KEY?.trim() ?? "";
  if (parsed?.from === from) return parsed.key;
  let key: KeyObject | null = null;
  if (from) {
    try {
      key = createPrivateKey(from.includes("BEGIN") ? from.replace(/\\n/g, "\n") : Buffer.from(from, "base64").toString("utf8"));
    } catch {
      console.error("push: APNS_KEY isn't a readable .p8 key");
    }
  }
  parsed = { from, key };
  return key;
}

export const pushConfigured = () => Boolean(signingKey() && process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID);

const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");

let jwt: { value: string; at: number; for: string } | undefined;
function providerToken(key: KeyObject): string {
  const signedFor = `${process.env.APNS_KEY_ID}.${process.env.APNS_TEAM_ID}`;
  if (jwt && jwt.for === signedFor && Date.now() - jwt.at < JWT_MS) return jwt.value;
  const at = Date.now();
  const unsigned = `${b64({ alg: "ES256", kid: process.env.APNS_KEY_ID })}.${b64({ iss: process.env.APNS_TEAM_ID, iat: Math.floor(at / 1000) })}`;
  const signature = sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  jwt = { value: `${unsigned}.${signature}`, at, for: signedFor };
  return jwt.value;
}

let session: ClientHttp2Session | undefined;
/** Apple asks senders to keep one connection open rather than reconnect for each notification. */
function connection(): ClientHttp2Session {
  if (session && !session.closed && !session.destroyed) return session;
  const s = connect(process.env.APNS_URL || "https://api.push.apple.com");
  const drop = () => {
    if (session === s) session = undefined;
  };
  s.on("error", drop);
  s.on("close", drop);
  s.on("goaway", drop);
  s.setTimeout(10 * 60_000, () => s.close());
  s.unref();
  session = s;
  return s;
}

function post(device: string, headers: Record<string, string | number>, body: string): Promise<{ status: number; reason: string }> {
  return new Promise((resolve, reject) => {
    const req = connection().request({ ":method": "POST", ":path": `/3/device/${device}`, ...headers });
    let status = 0;
    let text = "";
    req.setEncoding("utf8");
    req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error("Apple didn't answer in time")));
    req.on("response", (h) => (status = Number(h[":status"])));
    req.on("data", (chunk: string) => (text += chunk));
    req.on("error", reject);
    req.on("close", () => {
      if (!status) return reject(new Error("The connection to Apple closed"));
      let reason = "";
      try {
        reason = (JSON.parse(text) as { reason?: string }).reason ?? "";
      } catch {
        // delivered: Apple answers with an empty body
      }
      resolve({ status, reason });
    });
    req.end(body);
  });
}

/** Reasons that mean this phone will never take a notification at this address again. */
const GONE = new Set(["BadDeviceToken", "Unregistered", "ExpiredToken", "DeviceTokenNotForTopic"]);

/** Sends one notification to one phone. "gone" means to forget the phone: the app was removed or notifications moved. */
export async function sendPush(device: string, m: PushMessage): Promise<"sent" | "gone" | "failed"> {
  const key = signingKey();
  if (!key || !pushConfigured()) return "failed";
  const payload = JSON.stringify({
    aps: {
      alert: { title: m.title, ...(m.body ? { body: m.body } : {}) },
      badge: m.badge,
      "thread-id": m.thread,
      ...(m.sound ? { sound: "default" } : {}),
      ...(m.passive ? { "interruption-level": "passive" } : {}),
    },
    body: { url: m.url }, // expo-notifications hands the app what's under "body" as the notification's data
  });
  const headers = () => ({
    authorization: `bearer ${providerToken(key)}`,
    "apns-topic": TOPIC,
    "apns-push-type": "alert",
    "apns-priority": m.passive ? 5 : 10,
    "apns-expiration": Math.floor(Date.now() / 1000) + EXPIRES_S,
    "apns-collapse-id": m.id,
  });
  for (let attempt = 1; ; attempt++) {
    try {
      const { status, reason } = await post(device, headers(), payload);
      if (status === 200) return "sent";
      if (GONE.has(reason)) return "gone";
      if (status < 500 || attempt > 1) {
        console.error(`push: Apple refused a notification (${status} ${reason})`);
        return "failed";
      }
    } catch (e) {
      // an idle connection may have died unnoticed: once more on a new one
      session?.destroy();
      session = undefined;
      if (attempt > 1) {
        console.error("push: couldn't reach Apple", e);
        return "failed";
      }
    }
  }
}
