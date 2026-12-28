import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { canonicalUrl, seoForPath } from "./pages";

function upsertMeta(selector: string, attributes: Record<string, string>): void {
  let element = document.head.querySelector(selector);
  if (!element) {
    element = document.createElement("meta");
    document.head.appendChild(element);
  }
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value);
  }
}

function upsertCanonical(href: string): void {
  let element = document.head.querySelector('link[rel="canonical"]');
  if (!element) {
    element = document.createElement("link");
    element.setAttribute("rel", "canonical");
    document.head.appendChild(element);
  }
  element.setAttribute("href", href);
}

/** Keep document title and crawl metadata aligned with the current route. */
export function SeoHead() {
  const { pathname } = useLocation();

  useEffect(() => {
    const page = seoForPath(pathname);
    const url = canonicalUrl(page.path);
    const robots = page.index ? "index, follow" : "noindex, nofollow";

    document.title = page.title;
    upsertMeta('meta[name="description"]', {
      name: "description",
      content: page.description,
    });
    upsertMeta('meta[name="robots"]', { name: "robots", content: robots });
    upsertCanonical(url);
    upsertMeta('meta[property="og:title"]', {
      property: "og:title",
      content: page.title,
    });
    upsertMeta('meta[property="og:description"]', {
      property: "og:description",
      content: page.description,
    });
    upsertMeta('meta[property="og:url"]', { property: "og:url", content: url });
    upsertMeta('meta[property="og:type"]', {
      property: "og:type",
      content: "website",
    });
    upsertMeta('meta[property="og:site_name"]', {
      property: "og:site_name",
      content: "VibePrompt",
    });
  }, [pathname]);

  return null;
}
