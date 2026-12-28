import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { SeoHead } from "./SeoHead";

describe("SeoHead", () => {
  it("sets homepage metadata", () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <SeoHead />
      </MemoryRouter>,
    );
    expect(document.title).toMatch(/review a project brief/i);
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute(
      "content",
      "index, follow",
    );
    expect(document.querySelector('link[rel="canonical"]')).toHaveAttribute(
      "href",
      "https://vibeprompt-lovat.vercel.app/",
    );
  });

  it("noindexes the login page", () => {
    render(
      <MemoryRouter initialEntries={["/login"]}>
        <SeoHead />
      </MemoryRouter>,
    );
    expect(document.title).toBe("Sign in · VibePrompt");
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute(
      "content",
      "noindex, nofollow",
    );
  });
});
