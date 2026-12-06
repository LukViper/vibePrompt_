import { Capacitor } from "@capacitor/core";

/** Custom scheme registered on both iOS and Android for OAuth return. */
export const NATIVE_AUTH_SCHEME = "vibeprompt";

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

/**
 * Map `vibeprompt://auth/callback?...` onto an in-app route.
 * Returns null when the URL is not an app callback.
 */
export function nativeReturnPath(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== `${NATIVE_AUTH_SCHEME}:`) return null;
  const host = parsed.hostname;
  const path = parsed.pathname && parsed.pathname !== "/" ? parsed.pathname : "";
  const route = host ? `/${host}${path}` : path || "/";
  return `${route}${parsed.search}${parsed.hash}`;
}
