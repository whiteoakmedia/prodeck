// Setup: where the lighting goes. The USB box (Enttec DMX USB Pro and boxes
// that speak its language) and network outputs: Art-Net or sACN, each
// sending the universe to one node or to everyone on the network.

import { useLighting } from "../../lightingStore";
import type { NetOutput } from "../../lib/tauri";
import { tr } from "../../lib/i18n";

export const KIND_NAME: Record<NetOutput["kind"], string> = { artnet: "Art-Net", sacn: "sACN" };

/** True when the lighting is reaching something: the box, or a network output. */
export function outputLive(st: { connected?: boolean; net?: { ok: boolean }[] } | undefined): boolean {
  return !!st?.connected || !!st?.net?.some((n) => n.ok);
}

export function OutputsPanel() {
  const L = useLighting();
  const st = L.snapshot?.status;
  const out = L.show.output;
  const universes = Math.max(1, ...L.show.fixtures.map((f) => f.universe || 1));
  const set = (fn: (o: typeof out) => typeof out) => L.updateShow((s) => ({ ...s, output: fn(s.output) }));
  const setNet = (id: string, patch: Partial<NetOutput>) => set((o) => ({ ...o, net: o.net.map((n) => (n.id === id ? { ...n, ...patch } : n)) }));
  const add = (kind: NetOutput["kind"]) =>
    set((o) => {
      const used = o.net.filter((n) => n.kind === kind).map((n) => n.universe);
      let u = kind === "sacn" ? 1 : 0;
      while (used.includes(u)) u++;
      return { ...o, net: [...o.net, { id: `net${Date.now().toString(36)}`, kind, universe: u, target: "", on: true, source: 1 }] };
    });

  return (
    <section className="lx-panel">
      <span className="lx-cap">{tr("Where the lights connect")}</span>

      <div className="lx-row">
        <span className="lx-box">
          <span className={`lx-dot ${out.usb ? (st?.connected ? "good" : "warn") : "off"}`} />
          <span>
            <span className="lx-strong">{tr("USB box")}{universes > 1 ? tr(", universe 1") : ""}</span>
            <span className="lx-muted">{!out.usb ? tr("Not used") : st?.connected ? tr("Enttec DMX USB Pro, sending") : st?.error ?? tr("Plug it into this computer")}</span>
          </span>
        </span>
        <button role="switch" aria-checked={out.usb} aria-label={tr("Use the USB box")} className={`lx-switch small${out.usb ? " on" : ""}`} onClick={() => set((o) => ({ ...o, usb: !o.usb }))}>
          <span />
        </button>
      </div>

      {out.net.map((n) => {
        const s = st?.net?.find((x) => x.id === n.id);
        return (
          <div key={n.id} className="lx-net">
            <div className="lx-row">
              <span className="lx-box">
                <span className={`lx-dot ${!n.on ? "off" : s?.ok ? "good" : "warn"}`} />
                <span>
                  <span className="lx-strong">
                    {universes > 1 ? tr`ProDeck universe ${n.source ?? 1} as ` : ""}
                    {KIND_NAME[n.kind]}{tr(" universe ")}{n.universe}
                  </span>
                  <span className="lx-muted">{!n.on ? tr("Off") : s?.error ? s.error : s?.ok ? tr`Sending to ${n.target ? s.to : n.kind === "sacn" ? tr("everyone (multicast)") : tr("everyone (broadcast)")}` : tr("Starting...")}</span>
                </span>
              </span>
              <button role="switch" aria-checked={n.on} aria-label={tr`${KIND_NAME[n.kind]} universe ${n.universe} on`} className={`lx-switch small${n.on ? " on" : ""}`} onClick={() => setNet(n.id, { on: !n.on })}>
                <span />
              </button>
            </div>
            <div className="lx-net-fields">
              {universes > 1 && (
                <label>
                  <span className="lx-muted">{tr("Carries")}</span>
                  <select className="lx-select" aria-label={tr("Which ProDeck universe it carries")} value={n.source ?? 1} onChange={(e) => setNet(n.id, { source: Number(e.target.value) })}>
                    {Array.from({ length: universes }, (_, i) => i + 1).map((u) => (
                      <option key={u} value={u}>
                        {tr("Universe ")}{u}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                <span className="lx-muted">{universes > 1 ? tr("As universe") : tr("Universe")}</span>
                <input
                  className="lx-input tiny"
                  type="number"
                  min={n.kind === "sacn" ? 1 : 0}
                  max={n.kind === "sacn" ? 63999 : 32767}
                  value={n.universe}
                  onChange={(e) => setNet(n.id, { universe: Math.max(n.kind === "sacn" ? 1 : 0, Math.min(n.kind === "sacn" ? 63999 : 32767, Number(e.target.value) || 0)) })}
                />
              </label>
              <label className="lx-net-target">
                <span className="lx-muted">{tr("Send to")}</span>
                <input className="lx-input" placeholder={tr("Everyone on the network")} aria-label={tr("Node address")} value={n.target} onChange={(e) => setNet(n.id, { target: e.target.value.trim() })} />
              </label>
              <button className="lx-link danger" onClick={() => set((o) => ({ ...o, net: o.net.filter((x) => x.id !== n.id) }))}>
                {tr("Remove")}
              </button>
            </div>
          </div>
        );
      })}

      <div className="lx-row lx-net-add">
        <button className="lx-chip" onClick={() => add("artnet")}>
          {tr("Add Art-Net")}
        </button>
        <button className="lx-chip" onClick={() => add("sacn")}>
          {tr("Add sACN")}
        </button>
      </div>
      <span className="lx-muted">
        {tr("For lights or DMX nodes on the network. Put the node's address in Send to when you can: it's kinder to a Wi-Fi network than sending to everyone. ")}{universes > 1 ? tr("The USB box sends universe 1; each network output sends the universe you pick.") : tr("Every output carries the same 512 channels.")}
      </span>
    </section>
  );
}
