// Support for White Oak Media, who give ProDeck away. Their public support
// page (it takes the donation itself), so the app holds no keys: it only
// opens a page in the browser.
//
// Booth computer only. Phone app stores require their own in-app payments for
// tips to a developer, so the crew app and phones never show it.

import { IS_DEMO } from "./demo";
import { IS_WEB } from "./tauri";

/** White Oak Media's support page. Empty = support links are hidden. */
export const TIP_URL = "https://www.whiteoakmedia.io/tools/support";

export function tipUrl(): string {
  if (TIP_URL) return TIP_URL;
  // The demo shows the button so it can be seen before the link exists.
  return IS_DEMO ? "https://buy.stripe.com/" : "";
}

export const showTips = (): boolean => !IS_WEB && !!tipUrl();

/**
 * Church Studio, White Oak Media's church website builder: one quiet line
 * under the sidebar credit and a card in Settings, Help & support. Booth
 * computer only, like the support link: phones, kiosks and TVs never show it.
 */
export const STUDIO_URL = "https://churchstudio.io/";
export const studioUrl = (where: "sidebar" | "settings" | "website"): string => `${STUDIO_URL}?utm_source=prodeck&utm_medium=app&utm_campaign=${where}`;
export const showStudio = (): boolean => !IS_WEB && !!STUDIO_URL;

/** Church Studio's start page. A website goes in as `site`, a bare name as `name` (it finds the church), the same as churchstudio.io's own box. */
export const STUDIO_START = "https://studio.whiteoakmedia.io/start";
const looksLikeSite = (s: string) => !/\s/.test(s) && /\.[a-z]{2,}(\/|$|\?|#)/i.test(s);
/** `via` says where in ProDeck it was opened: the Website page or the What's new tour. */
export function studioStartUrl(input: string, via = "prodeck-website"): string {
  const v = input.trim();
  const q = new URLSearchParams();
  if (!v) q.set("via", via);
  else if (looksLikeSite(v)) {
    q.set("site", v);
    q.set("via", via);
  } else {
    q.set("name", v);
    q.set("find", "1");
    q.set("via", `${via}-noweb`);
  }
  q.set("utm_source", "prodeck");
  q.set("utm_medium", "app");
  q.set("utm_campaign", "website");
  return `${STUDIO_START}?${q.toString()}`;
}
