import { describe, expect, it } from "vitest";
import { PUBLIC_SITEMAP_PATHS, canonicalUrl, seoForPath } from "./pages";

describe("seoForPath", () => {
  it("indexes only the public homepage", () => {
    const home = seoForPath("/");
    expect(home.index).toBe(true);
    expect(home.title).toMatch(/VibePrompt/);
    expect(canonicalUrl(home.path)).toBe("https://vibeprompt-lovat.vercel.app/");
    expect(PUBLIC_SITEMAP_PATHS).toEqual(["/"]);
  });

  it("marks authentication pages noindex and keeps unique titles", () => {
    const paths = [
      "/login",
      "/signup",
      "/forgot-password",
      "/auth/callback",
      "/auth/reset-password",
    ];
    const titles = paths.map((path) => seoForPath(path).title);
    expect(new Set(titles).size).toBe(paths.length);
    for (const path of paths) {
      expect(seoForPath(path).index).toBe(false);
    }
  });
});
