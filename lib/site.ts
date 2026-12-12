/**
 * Everything that names the organization running this board. Set these in your hosting provider's
 * environment settings (see .env.example). They are read at build time, so redeploy after changing them.
 */
const env = (v: string | undefined, fallback: string) => (v && v.trim() ? v.trim() : fallback);

export const SITE = {
  /** Shown in the top bar, the browser tab and link previews. */
  name: env(process.env.NEXT_PUBLIC_SITE_NAME, "Outage Intelligence"),
  /** Public address of the board, with no trailing slash. Used for the sitemap and link previews. */
  url: env(process.env.NEXT_PUBLIC_SITE_URL, "http://localhost:3000").replace(/\/+$/, ""),
  /** Your organization's name. Leave empty to keep the board unbranded. */
  org: env(process.env.NEXT_PUBLIC_ORG_NAME, ""),
  /** Optional links to your own terms of use and privacy notice. Hidden when empty. */
  termsUrl: env(process.env.NEXT_PUBLIC_TERMS_URL, ""),
  privacyUrl: env(process.env.NEXT_PUBLIC_PRIVACY_URL, ""),
};

/** The organization's name for use inside a sentence. */
export const OWNER = SITE.org || "the operator of this board";
