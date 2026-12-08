import { describe, expect, it } from "vitest";
import { obsHealth, type ObsSeen } from "../lib/obsHealth";

const base: ObsSeen = {
  enabled: true,
  up: true,
  ever: true,
  wasLive: false,
  streaming: false,
  recording: false,
  streamMs: 0,
  droppedPct: 0,
  congestion: 0,
};

describe("OBS on System Health", () => {
  it("stays off the strip when OBS isn't set up", () => {
    expect(obsHealth({ ...base, enabled: false })).toBeNull();
  });

  it("reads ready, recording or live with the stream clock", () => {
    expect(obsHealth(base)).toMatchObject({ state: "ok", detail: "ready", flash: false, alert: null });
    expect(obsHealth({ ...base, recording: true })?.detail).toBe("recording");
    expect(obsHealth({ ...base, streaming: true, streamMs: 3_723_000 })?.detail).toBe("live 1:02:03");
  });

  it("warns when the stream is struggling", () => {
    expect(obsHealth({ ...base, streaming: true, droppedPct: 8 })?.state).toBe("warn");
    expect(obsHealth({ ...base, streaming: true, congestion: null })?.detail).toBe("can't reach the stream service");
  });

  it("is red but quiet when OBS was never reached this session", () => {
    expect(obsHealth({ ...base, up: false, ever: false })).toMatchObject({ state: "bad", flash: false, alert: null });
  });

  it("flashes and raises a red alert when OBS drops after being connected", () => {
    const h = obsHealth({ ...base, up: false });
    expect(h).toMatchObject({ state: "bad", flash: true, detail: "disconnected" });
    expect(h?.alert?.severity).toBe("crit");
    const live = obsHealth({ ...base, up: false, wasLive: true });
    expect(live?.detail).toBe("dropped while live");
    expect(live?.alert?.message).toMatch(/dropped while live/);
  });

  it("follows the house rules for copy", () => {
    const h = obsHealth({ ...base, up: false, wasLive: true });
    expect(h?.alert?.message).not.toMatch(/[-‐-―−]/);
  });
});
