import "server-only";

/** Where people get the iPhone app: TestFlight's public link for now, the App Store later. Null until it's set. */
export function iphoneAppUrl(): string | null {
  const url = process.env.IPHONE_APP_URL?.trim();
  return url?.startsWith("https://") ? url : null;
}
