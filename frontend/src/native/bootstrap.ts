import { Capacitor } from "@capacitor/core";
import { nativeReturnPath } from "./platform";

const DARK = "#0d0f12";
const LIGHT = "#fafafa";

export async function applyNativeChrome(theme: "dark" | "light"): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const color = theme === "dark" ? DARK : LIGHT;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", color);
  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    await StatusBar.setStyle({
      style: theme === "dark" ? Style.Dark : Style.Light,
    });
    if (Capacitor.getPlatform() === "android") {
      await StatusBar.setBackgroundColor({ color });
    }
  } catch {
    // Status bar is unavailable until the native bridge is ready.
  }
}

async function followNativeUrl(raw: string): Promise<void> {
  const path = nativeReturnPath(raw);
  if (!path) return;
  try {
    const { Browser } = await import("@capacitor/browser");
    await Browser.close();
  } catch {
    // The in-app browser may already be closed.
  }
  const here = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (here === path) return;
  window.location.assign(`${window.location.origin}${path}`);
}

/** Status bar, keyboard, splash, and OAuth return. No-op in the browser. */
export async function bootstrapNative(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  document.documentElement.classList.add("native");

  const stored = localStorage.getItem("vibeprompt_theme");
  await applyNativeChrome(stored === "light" ? "light" : "dark");

  const { Keyboard } = await import("@capacitor/keyboard");
  const showKeyboard = () => document.documentElement.classList.add("keyboard-open");
  const hideKeyboard = () => document.documentElement.classList.remove("keyboard-open");
  await Keyboard.addListener("keyboardWillShow", showKeyboard);
  await Keyboard.addListener("keyboardDidShow", showKeyboard);
  await Keyboard.addListener("keyboardWillHide", hideKeyboard);
  await Keyboard.addListener("keyboardDidHide", hideKeyboard);

  const { App } = await import("@capacitor/app");
  await App.addListener("appUrlOpen", (event) => {
    void followNativeUrl(event.url);
  });
  const launch = await App.getLaunchUrl();
  if (launch?.url) await followNativeUrl(launch.url);

  const { SplashScreen } = await import("@capacitor/splash-screen");
  await SplashScreen.hide();
}
