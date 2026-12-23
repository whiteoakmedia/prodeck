import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

describe("help search in Spanish", () => {
  let search: typeof import("../help/search");
  let ask: typeof import("../lib/helpAsk");

  beforeAll(async () => {
    vi.resetModules();
    localStorage.setItem("prodeck.language", "es");
    await (await import("../lib/i18n")).loadLanguage();
    search = await import("../help/search");
    ask = await import("../lib/helpAsk");
  });
  afterAll(() => {
    localStorage.clear();
    document.documentElement.lang = "en";
  });

  const top = (q: string) => search.searchHelp(q)[0]?.topic.id;

  it("finds topics by what people call them, with or without accents", () => {
    expect(top("música de entrada")).toBe("walk-in-music");
    expect(top("musica de entrada")).toBe("walk-in-music");
    expect(top("cómo agrego un televisor con fire tv")).toBe("tv-screens");
    expect(top("la neblina no funciona")).toBe("lighting-haze");
  });

  it("still understands the English words", () => {
    expect(top("walk-in music")).toBe("walk-in-music");
  });

  it("tells the help assistant to answer in Spanish", () => {
    expect(ask.helpSystem([])[0].text).toContain("Answer in Rioplatense Spanish");
  });
});
