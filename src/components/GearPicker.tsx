import { GEAR_GROUPS, type GearId } from "../lib/gear";
import { tr } from "../lib/i18n";

// The "What you have" checklist (lib/gear.ts), in Settings and first-run
// setup. Gear that's already set up is ticked and can't be unticked: it
// shows whatever the list says, and the box says why.
export function GearPicker({
  value,
  locked = [],
  disabled = false,
  onChange,
}: {
  value: GearId[];
  locked?: GearId[];
  disabled?: boolean;
  onChange: (next: GearId[]) => void;
}) {
  const on = new Set<GearId>([...value, ...locked]);
  const toggle = (id: GearId) => {
    const next = new Set(value);
    next.has(id) ? next.delete(id) : next.add(id);
    onChange(GEAR_GROUPS.flatMap((g) => g.items.map((i) => i.id)).filter((g) => next.has(g)));
  };
  return (
    <div className={`gear-pick ${disabled ? "off" : ""}`}>
      {GEAR_GROUPS.map((grp) => (
        <fieldset key={grp.group} className="gear-group" disabled={disabled}>
          <legend>{grp.group}</legend>
          {grp.items.map((it) => {
            const isLocked = locked.includes(it.id);
            return (
              <label key={it.id} className={`gear-item ${on.has(it.id) ? "on" : ""}`}>
                <input type="checkbox" checked={on.has(it.id)} disabled={isLocked} onChange={() => toggle(it.id)} />
                <span className="gear-text">
                  <strong>{it.label}</strong>
                  <span>{isLocked ? tr("Set up already, so it stays") : it.what}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
      ))}
    </div>
  );
}
