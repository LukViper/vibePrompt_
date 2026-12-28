export const SITE_ORIGIN = "https://vibeprompt-lovat.vercel.app";

export type SeoPage = {
  title: string;
  description: string;
  path: string;
  index: boolean;
};

const HOME: SeoPage = {
  title: "VibePrompt — review a project brief before you build",
  description:
    "VibePrompt stress-tests a project brief, challenges weak assumptions, and prepares an agent-ready specification before you spend coding time.",
  path: "/",
  index: true,
};

const AUTH_PAGES: Record<string, SeoPage> = {
  "/login": {
    title: "Sign in · VibePrompt",
    description: "Sign in to VibePrompt to save projects and resume a brief.",
    path: "/login",
    index: false,
  },
  "/signup": {
    title: "Create account · VibePrompt",
    description: "Create a VibePrompt account to save projects and resume discovery.",
    path: "/signup",
    index: false,
  },
  "/forgot-password": {
    title: "Reset password · VibePrompt",
    description: "Request a VibePrompt password reset link.",
    path: "/forgot-password",
    index: false,
  },
  "/auth/callback": {
    title: "Signing in · VibePrompt",
    description: "Completing VibePrompt sign-in.",
    path: "/auth/callback",
    index: false,
  },
  "/auth/reset-password": {
    title: "Choose a new password · VibePrompt",
    description: "Set a new password for your VibePrompt account.",
    path: "/auth/reset-password",
    index: false,
  },
};

export const PUBLIC_SITEMAP_PATHS = ["/"] as const;

export function seoForPath(pathname: string): SeoPage {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return HOME;
  const authPage = AUTH_PAGES[path];
  if (authPage) return authPage;
  return {
    title: "VibePrompt",
    description: HOME.description,
    path: "/",
    index: false,
  };
}

export function canonicalUrl(path: string): string {
  return path === "/" ? `${SITE_ORIGIN}/` : `${SITE_ORIGIN}${path}`;
}
