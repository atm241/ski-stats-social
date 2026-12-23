/** The phone app's sign-in, as the website sees it. Used by both the proxy and server code. */

/** API tokens look like "pp_<43 chars>" so they're recognisable if pasted somewhere they shouldn't be. */
export const API_TOKEN_PREFIX = "pp_";

/** Holds the app's API token inside its web views (see src/proxy.ts). */
export const APP_COOKIE = "pp_app";
export const APP_COOKIE_DAYS = 30;

/** The API token in an Authorization header, or null. */
export const bearerToken = (authorization: string | null) =>
  authorization?.startsWith(`Bearer ${API_TOKEN_PREFIX}`) ? authorization.slice(7).trim() : null;
