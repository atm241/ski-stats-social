import { type NextRequest, NextResponse } from "next/server";
import { APP_COOKIE, APP_COOKIE_DAYS, bearerToken } from "@/lib/appSession";

/**
 * Keeps the phone app's web views signed in. The app sends its API token as a header, but a web view
 * attaches headers to the first page only: links, saves and API calls after that arrive without it.
 * So the first page also leaves the token in a cookie, readable only by this server.
 *
 * Every page the app opens carries `X-Gapr-App`; without a token beside it the app is signed out, and
 * the cookie goes too. (Builds from before that header send only the token, which is enough to sign in.)
 */
export function proxy(req: NextRequest) {
  const res = NextResponse.next();
  const token = bearerToken(req.headers.get("authorization"));
  if (token) {
    res.cookies.set(APP_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: APP_COOKIE_DAYS * 86_400,
    });
  } else {
    res.cookies.delete(APP_COOKIE);
  }
  return res;
}

// Only pages opened by the app: everything else, uploads included, skips this entirely.
export const config = {
  matcher: [
    { source: "/((?!api/|_next/).*)", has: [{ type: "header", key: "authorization", value: "Bearer pp_.+" }] },
    { source: "/((?!api/|_next/).*)", has: [{ type: "header", key: "x-gapr-app" }] },
  ],
};
