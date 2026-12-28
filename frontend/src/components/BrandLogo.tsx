type Props = {
  /** Full wordmark (auth/sidebar) or compact VP mark (top bar / collapsed). */
  variant?: "full" | "mark";
  className?: string;
  alt?: string;
};

/**
 * Theme-aware VibePrompt logo.
 * Light theme → docs/vibePrompt_Logo.jpg
 * Dark theme  → docs/vibePrompt_logo(dark).jpeg
 */
export function BrandLogo({
  variant = "full",
  className = "",
  alt = "VibePrompt",
}: Props) {
  const lightSrc =
    variant === "mark"
      ? "/vibeprompt-mark-light.png"
      : "/vibeprompt-logo-light.png";
  const darkSrc =
    variant === "mark"
      ? "/vibeprompt-mark-dark.png"
      : "/vibeprompt-logo-dark.png";

  return (
    <span className={`brand-logo logo-wrapper brand-logo-${variant} ${className}`.trim()}>
      <img
        className="brand-logo-img brand-logo-for-light"
        src={lightSrc}
        alt={alt}
        decoding="async"
      />
      <img
        className="brand-logo-img brand-logo-for-dark"
        src={darkSrc}
        alt=""
        aria-hidden="true"
        decoding="async"
      />
    </span>
  );
}
