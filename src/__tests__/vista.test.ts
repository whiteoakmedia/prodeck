import { describe, expect, it } from "vitest";
import { kindInfo, newVistaButton, parseVistaAddress, vistaLabel, vistaProblem, vistaSummary } from "../lib/vista";

const both = { vista_host: "192.168.1.40", vista_midi_out: "Network Session 1" };

describe("Vista buttons", () => {
  it("says what each button does", () => {
    expect(vistaSummary({ ...newVistaButton("go"), cue: "2.5", list: "3" })).toBe("Go to cue 2.5 in cuelist 3");
    expect(vistaSummary({ ...newVistaButton("release"), list: "4" })).toBe("Release cuelist 4");
    expect(vistaSummary({ ...newVistaButton("grid"), grid: 1, row: 2, col: 3 })).toBe("Action Grid 1, row 2, column 3");
    expect(vistaSummary({ ...newVistaButton("spb"), spb: "spbNext" })).toBe("Super playback next");
    expect(vistaLabel({ ...newVistaButton("blackout") })).toBe("Blackout");
    expect(vistaLabel({ ...newVistaButton("blackout"), label: "  Lights out " })).toBe("Lights out");
  });

  it("knows which way each kind reaches Vista", () => {
    expect(kindInfo("go").via).toBe("midi");
    expect(kindInfo("playback").via).toBe("osc");
    expect(kindInfo("grid").via).toBe("osc");
  });

  it("explains why a button can't be pressed yet", () => {
    expect(vistaProblem({ ...newVistaButton("playback") }, {})).toMatch(/address/);
    expect(vistaProblem({ ...newVistaButton("go"), cue: "1" }, { vista_host: "x" })).toMatch(/MIDI/);
    expect(vistaProblem({ ...newVistaButton("go") }, both)).toMatch(/cue number/);
    expect(vistaProblem({ ...newVistaButton("go"), cue: "1.2.3" }, both)).toMatch(/cue number/);
    expect(vistaProblem({ ...newVistaButton("go"), cue: "1", list: "a" }, both)).toMatch(/Cuelist/);
    expect(vistaProblem({ ...newVistaButton("release") }, both)).toMatch(/cuelist/);
    expect(vistaProblem({ ...newVistaButton("fire"), cue: "200" }, both)).toMatch(/0 to 127/);
    expect(vistaProblem({ ...newVistaButton("go"), cue: "2.5", list: "3" }, both)).toBeNull();
    expect(vistaProblem({ ...newVistaButton("playback") }, both)).toBeNull();
  });

  it("reads addresses copied from Vista's External I/O Reference", () => {
    expect(parseVistaAddress("/V3/console/EX/1/playbackButton/panel/0/bank/1/row/2/col/4 1")).toEqual({
      ex: 1,
      button: { kind: "playback", panel: 0, bank: 1, row: 2, col: 4 },
    });
    expect(parseVistaAddress(" /V3/actionGrid/2/button/row/1/col/3 ")).toEqual({ button: { kind: "grid", grid: 2, row: 1, col: 3 } });
    expect(parseVistaAddress("/V3/console/EX/2/spbplay")).toEqual({ ex: 2, button: { kind: "spb", spb: "spbPlay" } });
    expect(parseVistaAddress("/V3/global/save")).toBeNull();
    expect(parseVistaAddress("")).toBeNull();
  });
});
