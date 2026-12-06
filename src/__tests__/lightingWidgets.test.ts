import { describe, expect, it } from "vitest";
import { WIDGETS, WIDGET_GROUP_ORDER, WIDGET_MAP } from "../widgets/registry";
import { DASHBOARD_TEMPLATES } from "../lib/dashboards";

describe("lighting widgets", () => {
  const lx = WIDGETS.filter((w) => w.type.startsWith("lx_"));

  it("come as a full set in their own group", () => {
    expect(lx.map((w) => w.type).sort()).toEqual(["lx_atmos", "lx_go", "lx_levels", "lx_looks", "lx_room", "lx_service", "lx_stage", "lx_status"]);
    expect(lx.every((w) => w.group === "Lighting")).toBe(true);
    expect(WIDGET_GROUP_ORDER).toContain("Lighting");
  });

  it("fit the dashboard's twelve columns", () => {
    for (const w of lx) expect(w.w, w.type).toBeLessThanOrEqual(12);
  });

  it("have a Lighting layout that uses only real widgets, without overlaps", () => {
    const t = DASHBOARD_TEMPLATES.find((d) => d.key === "lighting");
    expect(t).toBeTruthy();
    const ws = t!.build();
    for (const w of ws) {
      expect(WIDGET_MAP[w.type], w.type).toBeTruthy();
      expect(w.x + w.w, w.type).toBeLessThanOrEqual(12);
    }
    for (const a of ws)
      for (const b of ws) {
        if (a === b) continue;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap, `${a.type} and ${b.type}`).toBe(false);
      }
  });
});
