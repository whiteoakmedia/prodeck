// The gear list (gear.ts) as React sees it: what to show, and filling the
// list in once for a booth that was set up before the list existed.

import { useEffect, useMemo, useState } from "react";
import { useProDeck } from "../store";
import { useLighting } from "../lightingStore";
import { getSettings, IS_WEB, pcoOauthStatus, tvScreens, updateSettings } from "./tauri";
import { loadDashboards } from "./dashboards";
import { IS_SHOTS } from "./demo";
import { GEAR_LABEL, inferGear, shownGear, type GearId } from "./gear";

/** The gear to show here, or null for everything. Lights patched count as lighting. */
export function useShownGear(): Set<GearId> | null {
  const { settings } = useProDeck();
  const lights = useLighting().show.fixtures.length;
  return useMemo(() => shownGear(settings, lights > 0 ? ["lighting"] : []), [settings, lights]);
}

const NOTE_KEY = "prodeck.gearNote";

/**
 * Booth only, once: a booth that never picked its gear gets the list filled
 * in from what it has set up, and a note saying so. A fresh install (nothing
 * set up) is left for first-run setup, and shows everything until then.
 */
export function useGearFillIn(): { note: string | null; dismiss: () => void } {
  const { settings, refreshSettings } = useProDeck();
  const lighting = useLighting();
  const lights = lighting.show.fixtures.length;
  const [note, setNote] = useState<string | null>(null);
  const need = !IS_WEB && !IS_SHOTS && settings !== null && !settings.gear_set;

  useEffect(() => {
    if (IS_WEB || IS_SHOTS) return;
    try {
      const saved = localStorage.getItem(NOTE_KEY);
      if (saved && saved !== "0") setNote(saved);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!need) return;
    let alive = true;
    // Give the lighting show and the rest a moment to load first.
    const t = window.setTimeout(async () => {
      const [dash, tvs, pco] = await Promise.all([
        loadDashboards().catch(() => null),
        tvScreens().catch(() => []),
        pcoOauthStatus().then((o) => o.connected).catch(() => false),
      ]);
      if (!alive) return;
      const fresh = await getSettings().catch(() => null);
      if (!alive || !fresh || fresh.gear_set) return;
      const gear = inferGear(fresh, {
        widgetTypes: (dash ?? []).flatMap((d) => d.widgets.map((w) => w.type)),
        lights,
        tvs: tvs.length,
        pcoSignedIn: pco,
      });
      if (!gear.length) return; // a fresh install: first-run setup asks
      await updateSettings({ ...fresh, gear, gear_set: true });
      await refreshSettings();
      const text = gear.map((g) => GEAR_LABEL[g]).join(", ");
      try {
        localStorage.setItem(NOTE_KEY, text);
      } catch {
        /* ignore */
      }
      setNote(text);
    }, 4000);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
    // Once per launch, when the settings first say it's needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [need]);

  const dismiss = () => {
    setNote(null);
    try {
      localStorage.setItem(NOTE_KEY, "0");
    } catch {
      /* ignore */
    }
  };
  return { note, dismiss };
}
