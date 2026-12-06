import { Capacitor } from "@capacitor/core";
import type { PluginListenerHandle } from "@capacitor/core";
import { useEffect, useRef } from "react";

/**
 * Android system back. `handler` returns true when it consumed the press
 * (closed a drawer or modal). Otherwise the app exits.
 */
export function useAndroidBack(handler: () => boolean): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") {
      return;
    }
    let removed = false;
    let handle: PluginListenerHandle | undefined;
    void import("@capacitor/app").then(async ({ App }) => {
      const listener = await App.addListener("backButton", () => {
        if (!handlerRef.current()) void App.exitApp();
      });
      if (removed) void listener.remove();
      else handle = listener;
    });
    return () => {
      removed = true;
      void handle?.remove();
    };
  }, []);
}
