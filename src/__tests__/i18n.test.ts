import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The language is read once at start-up, so every case loads a fresh copy.
async function load(opts: { saved?: string; url?: string } = {}) {
  vi.resetModules();
  localStorage.clear();
  if (opts.saved) localStorage.setItem("prodeck.language", opts.saved);
  window.history.replaceState(null, "", opts.url ?? "/");
  const m = await import("../lib/i18n");
  await m.loadLanguage({
    Close: "Cerrar",
    "Next::crono": "Próximo",
    Next: "Siguiente",
    "Found {0} of {1}": "De {1}, encontramos {0}",
    "{0} song in {1}": "{0} canción en {1}",
    "{0} songs in {1}": "{0} canciones en {1}",
  });
  return m;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  document.documentElement.lang = "en";
});

describe("language", () => {
  it("starts in English and returns the text it was given", async () => {
    const { tr, language, locale } = await load();
    expect(language()).toBe("en");
    expect(locale("en-US")).toBe("en-US");
    expect(locale()).toBeUndefined();
    expect(tr("Close")).toBe("Close");
    expect(tr("Next", "crono")).toBe("Next");
    expect(tr`Found ${2} of ${5}`).toBe("Found 2 of 5");
    expect(document.documentElement.lang).not.toBe("es-419");
  });

  it("uses the dictionary once Spanish is chosen", async () => {
    const { tr, language, locale } = await load({ saved: "es" });
    expect(language()).toBe("es");
    expect(locale("en-US")).toBe("es-419");
    expect(tr("Close")).toBe("Cerrar");
    expect(tr`Found ${2} of ${5}`).toBe("De 5, encontramos 2");
    expect(document.documentElement.lang).toBe("es-419");
  });

  it("keeps the same word apart by context, and falls back to the plain entry", async () => {
    const { tr } = await load({ saved: "es" });
    expect(tr("Next", "crono")).toBe("Próximo");
    expect(tr("Next")).toBe("Siguiente");
    expect(tr("Close", "nowhere")).toBe("Cerrar");
  });

  it("shows English for text nobody has translated", async () => {
    const { tr } = await load({ saved: "es" });
    expect(tr("Brand new")).toBe("Brand new");
    expect(tr`Brand new ${1}`).toBe("Brand new 1");
  });

  it("keeps the spaces around a fragment", async () => {
    const { tr } = await load({ saved: "es" });
    expect(tr(" Close ")).toBe(" Cerrar ");
  });

  it("never rewrites a value that looks like a placeholder or an entry", async () => {
    const { tr } = await load({ saved: "es" });
    expect(tr`Found ${"{1}"} of ${"Close"}`).toBe("De Close, encontramos {1}");
  });

  it("picks one or many", async () => {
    const en = await load();
    expect(en.trn(1, "{0} song in {1}", "{0} songs in {1}", "A")).toBe("1 song in A");
    expect(en.trn(0, "{0} song in {1}", "{0} songs in {1}", "A")).toBe("0 songs in A");
    const es = await load({ saved: "es" });
    expect(es.trn(1, "{0} song in {1}", "{0} songs in {1}", "A")).toBe("1 canción en A");
    expect(es.trn(3, "{0} song in {1}", "{0} songs in {1}", "A")).toBe("3 canciones en A");
  });

  it("ignores a language it doesn't know", async () => {
    const { language } = await load({ saved: "xx" });
    expect(language()).toBe("en");
  });

  it("lets a link choose the language, for screens nobody can tap", async () => {
    const { language } = await load({ url: "/?kiosk=lobby&lang=es" });
    expect(language()).toBe("es");
    expect(localStorage.getItem("prodeck.language")).toBeNull();
  });

  it("saves the choice for the next start", async () => {
    const { saveLanguage } = await load();
    saveLanguage("es");
    expect(localStorage.getItem("prodeck.language")).toBe("es");
  });
});
