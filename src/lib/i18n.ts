// Which language ProDeck shows, chosen per device in Settings (or More on a
// phone). English is what's written in the code, so English needs no
// dictionary: `tr("Close")` is just "Close". In Spanish the same text is looked
// up in src/locales/es.json, and anything missing there shows in English.
//
//   tr("Close")                 a fixed text
//   tr`Found ${n} lights`       a text with values: its entry is "Found {0} lights"
//   trn(n, "{0} light", "{0} lights")   one or many; more values follow as {1}, {2}
//   tr("Next", "crono")         one word, two meanings: its entry is "Next::crono"
//
// Only for words a person reads. Never wrap ids, saved values, text a church
// typed, or anything compared in code. Rules and glossary: LOCALIZATION.md.

export type Language = "en" | "es";

export const LANGUAGES: { id: Language; label: string }[] = [
  { id: "en", label: "English" },
  { id: "es", label: "Español" },
];

const KEY = "prodeck.language";
const known = (v: string | null): Language | null => (v === "en" || v === "es" ? v : null);

function read(): Language {
  // Also imported where there is no window (the cloud workers).
  if (typeof window === "undefined") return "en";
  try {
    // A kiosk has nobody to tap Settings, so its link can carry the language.
    const fromLink = known(new URLSearchParams(window.location.search).get("lang"));
    return fromLink ?? known(localStorage.getItem(KEY)) ?? "en";
  } catch {
    return "en";
  }
}

const current: Language = read();
let entries: Record<string, string> | null = null;

export const language = (): Language => current;

/** The locale for dates and numbers: `english` is what the code used already. */
export const locale = (english?: string): string | undefined => (current === "es" ? "es-419" : english);

/** Remember the choice. It applies the next time the app loads. */
export function saveLanguage(l: Language): void {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* private mode: the choice lasts until the app closes */
  }
}

/**
 * Load the dictionary. main.tsx waits for this before loading the app, because
 * many labels are built once, when their file loads. If it can't be fetched the
 * app opens in English.
 */
export async function loadLanguage(override?: Record<string, string>): Promise<void> {
  if (current === "en") return;
  try {
    entries = override ?? (await import("../locales/es.json")).default;
    document.documentElement.lang = "es-419";
  } catch {
    entries = null;
  }
}

function find(text: string, context?: string): string | undefined {
  if (!entries) return undefined;
  const get = (k: string) => (Object.prototype.hasOwnProperty.call(entries, k) ? entries![k] : undefined);
  return (context ? get(`${text}::${context}`) : undefined) ?? get(text);
}

function lookup(text: string, context?: string): string {
  const exact = find(text, context);
  if (exact !== undefined) return exact;
  // JSX hands over fragments with the space that joins them to their neighbour.
  const core = text.trim();
  const hit = core && core !== text ? find(core, context) : undefined;
  return hit === undefined ? text : text.replace(core, () => hit);
}

export function tr(text: string, context?: string): string;
export function tr(parts: TemplateStringsArray, ...values: unknown[]): string;
export function tr(first: string | TemplateStringsArray, ...rest: unknown[]): string {
  if (typeof first === "string") return entries ? lookup(first, rest[0] as string | undefined) : first;
  const key = first.reduce((s, part, i) => `${s}{${i - 1}}${part}`);
  const text = entries ? lookup(key) : key;
  return text.replace(/\{(\d+)\}/g, (_, i) => String(rest[+i]));
}

/** One or many. {0} is the number; further values are {1}, {2} and so on. */
export function trn(n: number, one: string, many: string, ...more: unknown[]): string {
  const all: unknown[] = [n, ...more];
  return lookup(n === 1 ? one : many).replace(/\{(\d+)\}/g, (_, i) => String(all[+i]));
}
