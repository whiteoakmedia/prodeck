import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { IS_WEB, KIOSK_DASH, TALLY_PARAM, pcoOauthStatus } from "../lib/tauri";
import { IS_DEMO, IS_SHOTS, SHOT_WHATSNEW } from "../lib/demo";
import { isFreshInstall } from "../lib/onboarding";
import { requestNavigate } from "../lib/navigate";
import { openHelp } from "../help/nav";
import phoneEditor from "../assets/studio/phone-editor.webp";
import harbor from "../assets/studio/design-harbor.webp";
import voltage from "../assets/studio/design-voltage.webp";
import sanctuary from "../assets/studio/design-sanctuary.webp";
import evergreen from "../assets/studio/design-evergreen.webp";
import ink from "../assets/studio/design-ink.webp";
import beacon from "../assets/studio/design-beacon.webp";
import { studioStartUrl } from "../lib/tip";
import { useProDeck } from "../store";
import { useTracking } from "../trackingStore";
import { openExternal } from "../lib/openExternal";
import {
  ALSO_NEW,
  HEADLINERS,
  HERO,
  SUPPORT,
  STUDIO_SHOWCASE,
  LIGHTING_OPEN_KEY,
  WHATS_NEW_EVENT,
  decide,
  markSeen,
  readSeen,
  settingsTarget,
  type Art,
  type Feature,
} from "../lib/whatsNew";
import { shows } from "../lib/gear";
import { useShownGear } from "../lib/useGear";
import { Icon } from "./Icon";
import "./whatsNew.css";
import { tr } from "../lib/i18n";

// Full screen "What's new" showcase (lib/whatsNew.ts has the rules and copy),
// in the app's own colours (App.css tokens), so it follows the theme.
// Booth only, silent (the booth feeds the house), and never over a service.

/** `blocked`: another full screen thing is up, so wait (none today). */
export function WhatsNewHost({ blocked = false }: { blocked?: boolean }) {
  const [open, setOpen] = useState(() => IS_SHOTS && SHOT_WHATSNEW);
  const [fresh, setFresh] = useState<boolean | null>(null);
  const { settings } = useProDeck();
  const tracking = useTracking();
  const inService = !tracking.rehearsal;

  // A brand new install has nothing to compare with; Setup is its first screen.
  useEffect(() => {
    if (IS_WEB || IS_DEMO || settings === null || fresh !== null) return;
    void pcoOauthStatus()
      .then((o) => o.connected)
      .catch(() => false)
      .then((pco) => setFresh(isFreshInstall(settings, pco)));
  }, [settings, fresh]);

  useEffect(() => {
    if (open) return;
    const d = decide(readSeen(), {
      isWeb: IS_WEB,
      kiosk: !!KIOSK_DASH || TALLY_PARAM !== null,
      demo: IS_DEMO,
      freshInstall: fresh,
      inService,
      otherOverlay: blocked,
    });
    if (d === "mark") markSeen();
    if (d === "show") {
      markSeen(); // seen once it's up, so a restart never loops it
      setOpen(true);
    }
  }, [fresh, inService, blocked, open]);

  useEffect(() => {
    if (IS_WEB) return;
    const reopen = () => setOpen(true);
    window.addEventListener(WHATS_NEW_EVENT, reopen);
    return () => window.removeEventListener(WHATS_NEW_EVENT, reopen);
  }, []);

  if (!open || IS_WEB) return null;
  return <WhatsNew atemOn={!!settings?.atem_enabled} onClose={() => setOpen(false)} />;
}

export function WhatsNew({ atemOn, onClose }: { atemOn: boolean; onClose: () => void }) {
  const doneRef = useRef<HTMLButtonElement>(null);
  // Cards for gear the church doesn't have are left out (lib/gear.ts).
  const gear = useShownGear();
  const heads = HEADLINERS.filter((f) => shows(f.needs, gear));
  const also = ALSO_NEW.filter((f) => shows(f.needs, gear));
  const [closing, setClosing] = useState(false);

  const close = (then?: () => void) => {
    setClosing(true);
    setTimeout(() => {
      onClose();
      then?.();
    }, 220);
  };

  useEffect(() => {
    doneRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const actions = (f: Feature) => {
    const target = settingsTarget(f, atemOn);
    return (
      <div className="wn-actions">
        {f.page && (
          <button
            className={f.showcase ? "btn small" : "btn small primary"}
            onClick={() =>
              close(() => {
                if (f.lightingPart) {
                  try {
                    localStorage.setItem("lx-setup-part", f.lightingPart);
                    localStorage.setItem(LIGHTING_OPEN_KEY, f.lightingPart);
                  } catch {
                    /* private window: Lighting opens on Run */
                  }
                }
                requestNavigate(f.page!);
              })
            }
          >
            {f.pageLabel ?? tr("Open it")}
          </button>
        )}
        {target && (
          <button className="btn small primary" onClick={() => close(() => requestNavigate("settings", target))}>
            {f.settingsLabel ?? tr("Set it up")}
          </button>
        )}
        {f.help && (
          <button className="btn small ghost" onClick={() => close(() => openHelp(f.help))}>
            {tr("Read more")}
          </button>
        )}
      </div>
    );
  };

  const support = () => openExternal(SUPPORT.url);

  return (
    <div
      className={`wn ${closing ? "wn-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="wn-title"
    >
      <div className="wn-sky" aria-hidden="true">
        <span className="wn-glow" />
        <span className="wn-gridlines" />
      </div>

      <div className="wn-bar">
        <button className="btn wn-bar-support" onClick={support}>
          <HeartIcon /> {SUPPORT.button}
        </button>
        <button ref={doneRef} className="btn primary" onClick={() => close()}>
          {tr("Done")}
        </button>
      </div>

      <div className="wn-scroll">
        <header className="wn-hero">
          <ProDeckMark className="wn-hero-mark" />
          <div className="wn-kicker">{HERO.kicker}</div>
          <h1 id="wn-title" className="wn-title">
            {HERO.title.replace(/ProDeck$/, "")}
            <span>ProDeck</span>
          </h1>
          <p className="wn-sub">{HERO.sub}</p>
          <button className="wn-hero-support" onClick={support}>
            <HeartIcon />
            <span>{SUPPORT.heroLine}</span>
            <b>{SUPPORT.button}</b>
          </button>
        </header>

        <section className="wn-grid">
          {heads.map((f, i) =>
            f.showcase ? (
              <StudioCard key={f.id} f={f} i={i} actions={actions(f)} />
            ) : (
            <article key={f.id} className={`wn-card tone-${f.tone}`} style={{ "--i": i } as CSSProperties}>
              <div className="wn-art">{f.art && <ArtPiece art={f.art} />}</div>
              <div className="wn-body">
                <h2>{f.title}</h2>
                <div className="wn-tag">{f.tagline}</div>
                <p className="wn-what">{f.what}</p>
                <div className="wn-setup">
                  <div className="wn-setup-head">{tr("How to set it up")}</div>
                  <ol>
                    {f.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ol>
                </div>
                {actions(f)}
              </div>
            </article>
            ),
          )}
        </section>

        {also.length > 0 && <h2 className="wn-also-head">{tr("Also new")}</h2>}
        <section className="wn-also">
          {also.map((f, i) => (
            <article
              key={f.id}
              className={`wn-mini tone-${f.tone}`}
              style={{ "--i": i + heads.length } as CSSProperties}
            >
              <div className="wn-mini-icon">{f.icon && <Icon name={f.icon} size={18} />}</div>
              <h3>{f.title}</h3>
              <div className="wn-tag">{f.tagline}</div>
              <p className="wn-what">{f.what}</p>
              <p className="wn-mini-setup">{f.steps.join(" ")}</p>
              {actions(f)}
            </article>
          ))}
        </section>

        <section className="wn-support">
          <div className="wn-support-mark">
            <ProDeckMark className="wn-support-logo" loop />
          </div>
          <div className="wn-support-text">
            <div className="wn-kicker">{SUPPORT.kicker}</div>
            <h2>{SUPPORT.title}</h2>
            <p>{SUPPORT.text}</p>
            <ul>
              {SUPPORT.points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <button className="btn primary wn-support-btn" onClick={support}>
              <HeartIcon /> {SUPPORT.button}
            </button>
          </div>
        </section>

        <footer className="wn-foot">
          <span>{HERO.footer}</span>
          <button className="btn" onClick={() => close()}>
            {tr("Done")}
          </button>
        </footer>
      </div>
    </div>
  );
}

/** In the same order as STUDIO_SHOWCASE.designs. */
const STUDIO_DESIGNS = [harbor, ink, beacon, voltage, sanctuary, evergreen];

/**
 * Church Studio, White Oak Media's website builder, as its own showcase: its
 * designs taking turns in a browser, the phone editor, a guest planning a
 * visit, and a box that starts a church's new site right from the tour.
 */
function StudioCard({ f, i, actions }: { f: Feature; i: number; actions: ReactNode }) {
  const S = STUDIO_SHOWCASE;
  const [v, setV] = useState("");
  const [short, setShort] = useState(false);
  const go = () => {
    const t = v.trim();
    if (t && t.length < 3) return setShort(true);
    openExternal(studioStartUrl(t, "prodeck-tour"));
  };
  return (
    <article className={`wn-card wn-studio tone-${f.tone}`} style={{ "--i": i } as CSSProperties}>
      <div className="st-stage" aria-hidden="true">
        <div className="st-browser">
          <div className="st-bar">
            <i />
            <i />
            <i />
            <span>{tr("yourchurch.org")}</span>
          </div>
          <div className="st-screens">
            {STUDIO_DESIGNS.map((src, d) => (
              <img key={src} src={src} alt="" style={{ "--d": d } as CSSProperties} />
            ))}
          </div>
        </div>
        <div className="st-designs">
          {S.designs.map((name, d) => (
            <figure key={name} style={{ "--d": d } as CSSProperties}>
              <img src={STUDIO_DESIGNS[d]} alt="" />
              <figcaption>{name}</figcaption>
            </figure>
          ))}
        </div>
        <div className="st-phone">
          <img src={phoneEditor} alt="" />
        </div>
        <div className="st-guest">
          <span className="st-guest-icon">
            <svg viewBox="0 0 16 16" width="14" height="14">
              <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <span>
            <b>{S.guest}</b>
            <small>{S.guestSub}</small>
          </span>
        </div>
      </div>
      <div className="wn-body">
        <h2>{f.title}</h2>
        <div className="wn-tag">{f.tagline}</div>
        <p className="wn-what">{f.what}</p>
        <ul className="st-perks">
          {S.perks.map(([head, text]) => (
            <li key={head}>
              <span className="st-perk-icon">
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                  <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
              <span>
                <b>{head}</b> {text}
              </span>
            </li>
          ))}
        </ul>
        <ol className="st-road" aria-label={S.roadLabel}>
          {S.road.map((r) => (
            <li key={r}>
              <span className="st-stop" />
              {r}
            </li>
          ))}
        </ol>
        <form
          className="st-form"
          onSubmit={(e) => {
            e.preventDefault();
            go();
          }}
        >
          <label htmlFor="wn-studio-site" className="sr-only">
            {S.boxLabel}
          </label>
          <input
            id="wn-studio-site"
            value={v}
            onChange={(e) => {
              setV(e.target.value);
              setShort(false);
            }}
            placeholder={S.placeholder}
            autoComplete="off"
            spellCheck={false}
          />
          <button className="btn primary" type="submit">
            {S.go}
          </button>
        </form>
        {short && <p className="st-short">{S.tooShort}</p>}
        <div className="st-fine">
          <span className="st-rating">
            <b>5.0</b>
            <svg viewBox="0 0 100 20" width="60" height="12" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((k) => (
                <path key={k} transform={`translate(${k * 20} 0)`} d="M10 1.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.8l-5.2 2.7 1-5.8L1.6 7.6l5.8-.8z" />
              ))}
            </svg>
            {S.rating}
          </span>
          {S.fine.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
        {actions}
      </div>
    </article>
  );
}

/**
 * The ProDeck mark coming together, exactly as the ProDeck Crew splash plays
 * it (crew-app/src/Intro.tsx): the tall and low blocks slide in, the blue
 * square lands last with a small overshoot. `loop` replays it every few
 * seconds for the small pictures.
 */
function ProDeckMark({ className, loop }: { className?: string; loop?: boolean }) {
  return (
    <svg className={`wn-mark ${loop ? "wn-mark-loop" : ""} ${className ?? ""}`} viewBox="0 0 100 100" aria-hidden="true">
      <g fill="none">
        <rect className="wn-blk wn-blk-tall" x="11.25" y="11.25" width="25.5" height="77.5" rx="7.25" strokeWidth="10.5" />
        <rect className="wn-blk wn-blk-low" x="53.25" y="63.25" width="35.5" height="25.5" rx="7.25" strokeWidth="10.5" />
        <rect className="wn-blk wn-blk-blue" x="48" y="6" width="46" height="46" rx="16" />
      </g>
    </svg>
  );
}

function HeartIcon() {
  return (
    <svg className="wn-heart-icon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z" />
    </svg>
  );
}

// ------------------------------------------------------------- the pictures
// Pure CSS animation (whatsNew.css); no images, no sound.

function ArtPiece({ art }: { art: Art }) {
  switch (art) {
    case "app":
      return (
        <div className="art art-app">
          <div className="phone">
            <ProDeckMark className="app-mark" loop />
          </div>
          <span className="ring r1" /><span className="ring r2" /><span className="ring r3" />
        </div>
      );
    case "page":
      return (
        <div className="art art-page">
          <div className="phone shake">
            <div className="lock-time">9:41</div>
            <div className="notif">
              <b>{tr("Page from the booth")}</b>
              <span>{tr("Camera 2, come to the booth")}</span>
              <i>{tr("Got it")}</i>
            </div>
          </div>
        </div>
      );
    case "comms":
      return (
        <div className="art art-comms">
          <div className="phone">
            <div className="lines"><span>{tr("All")}</span><span>{tr("Cameras")}</span><span>{tr("Stage")}</span><span>{tr("Booth")}</span></div>
            <div className="talk">{tr("Talk")}</div>
            <div className="bars">
              {Array.from({ length: 7 }, (_, i) => (
                <span key={i} style={{ "--i": i } as CSSProperties} />
              ))}
            </div>
          </div>
        </div>
      );
    case "tally":
      return (
        <div className="art art-tally">
          <div className="phone tally-face">
            <span className="tl-live">{tr("LIVE")}</span>
            <span className="tl-next">{tr("NEXT")}</span>
            <span className="tl-cam">{tr("Camera 2")}</span>
          </div>
        </div>
      );
    case "lock":
      return (
        <div className="art art-lock">
          <div className="padlock">
            <span className="shackle" />
            <span className="body" />
          </div>
          <div className="addr">
            <span className="https">https://</span>{tr("yourchurch.local.prodeck.live")}
          </div>
        </div>
      );
    case "tv":
      return (
        <div className="art art-tv">
          <div className="tv">
            <div className="tv-code">
              {"4729".split("").map((d, i) => (
                <span key={i} style={{ "--i": i } as CSSProperties}>{d}</span>
              ))}
            </div>
            <div className="tv-dash">
              <span /><span /><span /><span /><span /><span />
            </div>
          </div>
          <div className="tv-stand" />
        </div>
      );
    case "poster":
      return (
        <div className="art art-poster">
          <div className="qr">
            {Array.from({ length: 25 }, (_, i) => (
              <span key={i} className={QR_ON.has(i) ? "on" : ""} style={{ "--i": (i * 7) % 25 } as CSSProperties} />
            ))}
          </div>
          <div className="approve">{tr("Approved")}</div>
        </div>
      );
    case "ipad":
      return (
        <div className="art art-ipad">
          <div className="tablet">
            <div className="tab-tally" />
            <div className="tab-talk">{tr("Talk")}</div>
            <div className="tab-nav"><span /><span /><span /><span /></div>
          </div>
        </div>
      );
    case "lighting":
      return (
        <div className="art art-lighting">
          <div className="truss">
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className="fixture" style={{ "--i": i } as CSSProperties}>
                <i className="beam" />
              </span>
            ))}
          </div>
          <div className="stage" />
          <div className="go">GO</div>
        </div>
      );
    case "vista":
      return (
        <div className="art art-vista">
          <div className="file">
            <b>.v3s</b>
            <span>{tr("Sunday show")}</span>
          </div>
          <div className="arrow" />
          <div className="rows">
            {[tr("Front wash"), tr("Spot 1"), tr("Spot 2"), tr("Riser LED"), tr("House")].map((r, i) => (
              <span key={r} style={{ "--i": i } as CSSProperties}>
                <i />
                {r}
              </span>
            ))}
          </div>
        </div>
      );
    case "patch":
      return (
        <div className="art art-patch">
          <div className="grid">
            {Array.from({ length: 48 }, (_, i) => (
              <span key={i} />
            ))}
            <b className="blk b1" />
            <b className="blk b2" />
            <b className="blk b3" />
            <b className="blk mover" />
          </div>
        </div>
      );
    case "follow":
      return (
        <div className="art art-follow">
          <div className="slides">
            {["Verse", "Chorus", "Bridge"].map((t, i) => (
              <span key={t} style={{ "--i": i } as CSSProperties}>
                {t}
              </span>
            ))}
          </div>
          <div className="wash" />
        </div>
      );
    case "screens":
      return (
        <div className="art art-screens">
          <div className="phone">
            <span className="row r1" /><span className="row r2" /><span className="row r3" />
            <div className="nav"><span /><span /><span /><span /></div>
          </div>
        </div>
      );
  }
}

const QR_ON = new Set([0, 1, 2, 4, 5, 7, 9, 10, 12, 14, 16, 18, 20, 21, 22, 24, 3, 15]);
