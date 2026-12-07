import { describe, expect, it } from "vitest";
import { studioStartUrl, studioUrl } from "../lib/tip";

describe("the Church Studio links", () => {
  it("says where in ProDeck it was opened from", () => {
    expect(studioUrl("sidebar")).toBe("https://churchstudio.io/?utm_source=prodeck&utm_medium=app&utm_campaign=sidebar");
    expect(studioUrl("settings")).toContain("utm_campaign=settings");
  });

  it("sends a website as the site to build from", () => {
    const u = new URL(studioStartUrl(" gracechurch.org "));
    expect(u.origin + u.pathname).toBe("https://studio.whiteoakmedia.io/start");
    expect(u.searchParams.get("site")).toBe("gracechurch.org");
    expect(u.searchParams.get("via")).toBe("prodeck-website");
    expect(u.searchParams.get("utm_source")).toBe("prodeck");
  });

  it("sends a church name to be found", () => {
    const u = new URL(studioStartUrl("Grace Life Church"));
    expect(u.searchParams.get("name")).toBe("Grace Life Church");
    expect(u.searchParams.get("find")).toBe("1");
    expect(u.searchParams.get("site")).toBeNull();
  });

  it("says when it came from the What's new tour", () => {
    expect(new URL(studioStartUrl("gracechurch.org", "prodeck-tour")).searchParams.get("via")).toBe("prodeck-tour");
    expect(new URL(studioStartUrl("Grace Life Church", "prodeck-tour")).searchParams.get("via")).toBe("prodeck-tour-noweb");
  });

  it("opens the start page when nothing was typed", () => {
    const u = new URL(studioStartUrl(""));
    expect(u.searchParams.get("site")).toBeNull();
    expect(u.searchParams.get("name")).toBeNull();
  });
});
