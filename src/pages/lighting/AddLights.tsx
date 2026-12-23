// Setup: add lights by searching for them, for churches without a patch
// list to import. Built-in lights come first, then the Open Fixture Library
// and the QLC+ library, about 2,400 lights between them. Picking one
// downloads its details once; they're kept in the show from then on.

import { useEffect, useMemo, useState } from "react";
import { modeOf, useLighting } from "../../lightingStore";
import { LIBRARY, allProfiles } from "../../lib/lighting/library";
import { fetchProfile, fixtureIndex, searchIndex, SOURCE_NAMES, type IndexEntry } from "../../lib/lighting/fixtureSources";
import { freeAddress } from "../../lib/lighting/show";
import type { FixtureProfile } from "../../lib/lighting/types";
import { MakeLight } from "./MakeLight";
import { tr, trn } from "../../lib/i18n";

type Hit = { kind: "have"; profile: FixtureProfile } | { kind: "find"; entry: IndexEntry };

/** With `replace`, the picked light type is used for those lights instead
 *  of adding new ones: for a light patched as the wrong model. With `at`,
 *  new lights start there (a free spot picked on the patch map). */
export function AddLights({ onDone, replace, at, onCancel }: { onDone: (msg: string) => void; replace?: { ids: string[]; name: string }; at?: { universe: number; address: number }; onCancel?: () => void }) {
  const L = useLighting();
  const [q, setQ] = useState("");
  const [index, setIndex] = useState<IndexEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [profile, setProfile] = useState<FixtureProfile | null>(null);
  const [mode, setMode] = useState("");
  const [count, setCount] = useState(1);
  const [start, setStart] = useState(1);
  const [name, setName] = useState("");
  const [making, setMaking] = useState(false);
  const [universe, setUniverse] = useState(at?.universe ?? 1);
  const usedUniverses = Math.max(1, ...L.show.fixtures.map((f) => f.universe || 1));

  useEffect(() => {
    fixtureIndex().then(setIndex).catch(() => setIndex([]));
  }, []);

  const hits: Hit[] = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const have = allProfiles()
      .filter((p) => words.every((w) => `${p.maker} ${p.model}`.toLowerCase().includes(w)))
      .slice(0, 8)
      .map((profile) => ({ kind: "have" as const, profile }));
    const known = new Set(have.map((h) => `${h.profile.maker} ${h.profile.model}`.toLowerCase()));
    const found = searchIndex(index ?? [], q, 30)
      .filter((e) => !known.has(`${e[0]} ${e[1]}`.toLowerCase()))
      .map((entry) => ({ kind: "find" as const, entry }));
    return [...have, ...found].slice(0, 30);
  }, [q, index]);

  const footprint = (p: FixtureProfile, m: string) => p.modes.find((x) => x.name === m)?.channels.length ?? 1;
  const choose = (p: FixtureProfile) => {
    setProfile(p);
    const m = p.modes[0]?.name ?? "";
    setMode(m);
    setName(p.model.replace(/^(.{0,18}).*$/, "$1").trim());
    setStart(at ? at.address : freeAddress(L.show.fixtures, (f) => modeOf(f)?.channels.length ?? 1, footprint(p, m), universe) || 1);
    setErr("");
  };
  const pick = async (h: Hit) => {
    if (h.kind === "have") return choose(h.profile);
    setBusy(true);
    setErr("");
    try {
      choose(await fetchProfile(h.entry));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const size = profile ? footprint(profile, mode) : 1;
  const last = start + size * count - 1;
  const clash = profile
    ? L.show.fixtures.find((f) => {
        const n = modeOf(f)?.channels.length ?? 1;
        return (f.universe || 1) === universe && f.address <= last && f.address + n - 1 >= start;
      })
    : undefined;

  const swap = () => {
    if (!profile || !replace) return;
    if (!allProfiles().some((p) => p.id === profile.id)) L.addProfile(profile);
    L.adoptProfile(replace.ids, profile, mode);
    onDone(trn(replace.ids.length, "{1} is now {2} {3} ({4}). Its address stays the same.", "{1} are now {2} {3} ({4}). Their addresses stay the same.", replace.name, profile.maker, profile.model, mode));
  };
  const replaceClash = (() => {
    if (!profile || !replace) return null;
    const others = L.show.fixtures.filter((f) => !replace.ids.includes(f.id));
    for (const id of replace.ids) {
      const f = L.show.fixtures.find((x) => x.id === id);
      if (!f) continue;
      const end = f.address + size - 1;
      if (end > 512) return tr`${f.name} would run past channel 512.`;
      const hit = others.find((o) => (o.universe || 1) === (f.universe || 1) && o.address <= end && o.address + (modeOf(o)?.channels.length ?? 1) - 1 >= f.address);
      if (hit) return tr`${f.name} would overlap ${hit.name} (channels ${f.address} to ${end}).`;
    }
    return null;
  })();
  const add = () => {
    if (!profile) return;
    if (!allProfiles().some((p) => p.id === profile.id)) L.addProfile(profile);
    const made = L.addLights({ profile, mode, count, start, name: name.trim() || profile.model, universe });
    onDone(tr`Added ${made.length} ${profile.model} at ${universe > 1 ? tr`universe ${universe}, ` : ""}${start}${made.length > 1 ? tr` to ${last}` : ""}. Set ${made.length > 1 ? tr("each light's") : tr("the light's")} address to match, then place ${made.length > 1 ? tr("them", "added") : tr("it", "added")} on the room plan.`);
  };

  return (
    <div className="lx-add">
      {!profile && making ? (
        <MakeLight
          startName={q}
          onCancel={() => setMaking(false)}
          onMade={(p) => {
            setMaking(false);
            choose(p);
          }}
        />
      ) : !profile ? (
        <>
          {replace && <span className="lx-strong">{tr("What is ")}{replace.name}{tr(", really?")}</span>}
          <input className="lx-input big" autoFocus placeholder={tr("Search by maker or model, like Chauvet Rogue")} aria-label={tr("Search for a light")} value={q} onChange={(e) => setQ(e.target.value)} />
          <span className="lx-muted">{index ? tr`${(index.length + allProfiles().length).toLocaleString()} lights to search, from ProDeck, the Open Fixture Library and the QLC+ library.` : tr("Loading the fixture list...")}</span>
          {busy && <span className="lx-muted">{tr("Getting that light's details...")}</span>}
          {err && <p className="lx-err">{err}</p>}
          <div className="lx-add-hits">
            {hits.map((h) => {
              const [maker, model, type, src] = h.kind === "have" ? [h.profile.maker, h.profile.model, h.profile.kind, ""] : [h.entry[0], h.entry[1], h.entry[2], SOURCE_NAMES[h.entry[3]]];
              return (
                <button key={h.kind === "have" ? h.profile.id : `${h.entry[3]}${h.entry[4]}`} className="lx-add-hit" disabled={busy} onClick={() => void pick(h)}>
                  <span className="lx-strong">{model}</span>
                  <span className="lx-muted">
                    {maker}
                    {type ? ` · ${type}` : ""}
                    {src ? ` · ${src}` : h.kind === "have" && LIBRARY.some((p) => p.id === h.profile.id) ? tr(" · built into ProDeck") : tr(" · in your show")}
                  </span>
                </button>
              );
            })}
            {q && index && !hits.length && <p className="lx-muted">{tr("Nothing matches. Try just the model, like Rogue R2.")}</p>}
          </div>
          <div className="lx-row">
            <button className="lx-link" onClick={() => setMaking(true)}>
              {tr("Can't find it? Make it from the light's manual")}
            </button>
            {onCancel && (
              <button className="lx-link" onClick={onCancel}>
                {tr("Cancel")}
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="lx-add-form">
          <div className="lx-row">
            <span>
              <span className="lx-strong">{profile.model}</span>
              <span className="lx-muted">
                {profile.maker}
                {profile.source && !/^https?:/.test(profile.source) ? ` · ${tr(profile.source)}` : ""}
              </span>
            </span>
            <button className="lx-link" onClick={() => setProfile(null)}>
              {tr("Pick another")}
            </button>
          </div>
          <label className="lx-add-field">
            <span className="lx-cap">{tr("Mode, as set on the light")}</span>
            <select
              className="lx-select"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value);
                setStart(freeAddress(L.show.fixtures, (f) => modeOf(f)?.channels.length ?? 1, footprint(profile, e.target.value), universe) || 1);
              }}
            >
              {profile.modes.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.name} · {m.channels.length} {m.channels.length === 1 ? tr("channel") : tr("channels")}
                </option>
              ))}
            </select>
          </label>
          {!replace && (
          <div className="lx-add-grid">
            <label className="lx-add-field">
              <span className="lx-cap">{tr("How many")}</span>
              <input className="lx-input" type="number" min={1} max={64} value={count} onChange={(e) => setCount(Math.max(1, Math.min(64, Number(e.target.value) || 1)))} />
            </label>
            <label className="lx-add-field">
              <span className="lx-cap">{tr("Universe")}</span>
              <select
                className="lx-select"
                value={universe}
                onChange={(e) => {
                  const u = Number(e.target.value);
                  setUniverse(u);
                  setStart(freeAddress(L.show.fixtures, (f) => modeOf(f)?.channels.length ?? 1, size, u) || 1);
                }}
              >
                {Array.from({ length: Math.min(8, usedUniverses + 1) }, (_, i) => i + 1).map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>
            <label className="lx-add-field">
              <span className="lx-cap">{tr("First address")}</span>
              <input className="lx-input" type="number" min={1} max={512} value={start} onChange={(e) => setStart(Math.max(1, Math.min(512, Number(e.target.value) || 1)))} />
            </label>
            <label className="lx-add-field">
              <span className="lx-cap">{tr("Name")}</span>
              <input className="lx-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("Front wash")} />
            </label>
          </div>
          )}
          {replace ? (
            <>
              <span className={replaceClash ? "lx-err" : "lx-muted"}>{replaceClash ?? `${trn(size, "{0} channel", "{0} channels")}. ${trn(replace.ids.length, "{1} keeps its address, place on the plan and the looks that use it.", "{1} keep their addresses, place on the plan and the looks that use them.", replace.name)}`}</span>
              <button className="lx-btn primary" disabled={!!replaceClash || !profile.modes.some((m) => m.name === mode)} onClick={swap}>
                {tr("Use this for ")}{replace.name}
              </button>
            </>
          ) : (
            <>
          <span className={last > 512 || clash ? "lx-err" : "lx-muted"}>
            {last > 512
              ? tr("That runs past channel 512. Use fewer lights or an earlier address.")
              : clash
                ? tr`Channels ${start} to ${last} overlap ${clash.name}. Pick another first address.`
                : count > 1
                  ? tr`Addresses ${start}, ${start + size}${count > 2 ? `, ${start + 2 * size}` : ""}${count > 3 ? tr(" and so on") : ""}, ${size} channels each, ending at ${last}.`
                  : tr`Channels ${start} to ${last}.`}
          </span>
          <button className="lx-btn primary" disabled={last > 512 || !!clash || !profile.modes.some((m) => m.name === mode)} onClick={add}>
            {tr("Add ")}{count === 1 ? tr("this light") : tr`${count} lights`}
          </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
