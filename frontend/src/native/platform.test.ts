import { describe, expect, it } from "vitest";
import { nativeReturnPath } from "./platform";

describe("nativeReturnPath", () => {
  it("maps OAuth callbacks onto the web route", () => {
    expect(nativeReturnPath("vibeprompt://auth/callback?code=abc")).toBe(
      "/auth/callback?code=abc",
    );
  });

  it("keeps hash fragments used by implicit recovery links", () => {
    expect(
      nativeReturnPath("vibeprompt://auth/reset-password#access_token=tok"),
    ).toBe("/auth/reset-password#access_token=tok");
  });

  it("ignores ordinary https links", () => {
    expect(nativeReturnPath("https://example.com/auth/callback")).toBeNull();
  });
});
