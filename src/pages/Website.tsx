// Website: Church Studio, White Oak Media's church website builder, in the
// sidebar. The people who give ProDeck away also build church websites; this
// page says what it does in Church Studio's own words, with its own product
// pictures (bundled, so it works offline), and hands off to its start page in
// the browser. Booth computer only (lib/tip.ts showStudio).

import { useState } from "react";
import { openExternal } from "../lib/openExternal";
import { studioStartUrl } from "../lib/tip";
import editorHome from "../assets/studio/editor-home.webp";
import signup from "../assets/studio/signup.webp";
import visitorsRoad from "../assets/studio/visitors-road.webp";
import phoneEditor from "../assets/studio/phone-editor.webp";
import harbor from "../assets/studio/design-harbor.webp";
import voltage from "../assets/studio/design-voltage.webp";
import sanctuary from "../assets/studio/design-sanctuary.webp";
import gather from "../assets/studio/design-gather.webp";
import ink from "../assets/studio/design-ink.webp";
import beacon from "../assets/studio/design-beacon.webp";
import evergreen from "../assets/studio/design-evergreen.webp";
import haven from "../assets/studio/design-haven.webp";
import quiet from "../assets/studio/design-quiet.webp";
import { tr } from "../lib/i18n";

const UTM = "utm_source=prodeck&utm_medium=app&utm_campaign=website";
const SIGN_IN = "https://studio.whiteoakmedia.io/signin";
const DEMO = `https://studio.whiteoakmedia.io/demo/harbor?${UTM}`;
const CALL = `https://calendar.app.google/fWS3D4oQQ6UBWGHQ9?${UTM}`;
const REVIEWS = "https://www.google.com/maps?cid=14364850314303992714";

/** Seen once: the sidebar's New tag goes away. */
export const WEBSITE_SEEN_KEY = "prodeck.websiteSeen";

const JOURNEY = [tr("Found on Google"), tr("Plans a visit"), tr("Welcome and reminder"), tr("In a seat Sunday")];
const DESIGNS: [string, string][] = [
  ["Harbor", harbor],
  ["Voltage", voltage],
  ["Sanctuary", sanctuary],
  ["Gather", gather],
  ["Ink", ink],
  ["Beacon", beacon],
  ["Evergreen", evergreen],
  ["Haven", haven],
  ["Quiet", quiet],
];

function Stars() {
  return (
    <svg className="ws-stars" viewBox="0 0 100 20" width="70" height="14" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <path key={i} transform={`translate(${i * 20} 0)`} d="M10 1.5l2.6 5.3 5.8.8-4.2 4.1 1 5.8L10 14.8l-5.2 2.7 1-5.8L1.6 7.6l5.8-.8z" />
      ))}
    </svg>
  );
}

/** A product picture in a browser window, its address in the bar. */
function Shot({ src, alt, address }: { src: string; alt: string; address: string }) {
  return (
    <figure className="ws-shot">
      <div className="ws-shot-bar" aria-hidden="true">
        <span />
        <span />
        <span />
        <em>{address}</em>
      </div>
      <img src={src} alt={alt} loading="lazy" />
    </figure>
  );
}

export function WebsitePage() {
  const [v, setV] = useState("");
  const [short, setShort] = useState(false);
  const go = () => {
    const t = v.trim();
    if (t && t.length < 3) return setShort(true);
    openExternal(studioStartUrl(t));
  };
  return (
    <div className="page ws">
      <section className="ws-hero">
        <div className="ws-hero-text">
          <span className="ws-eyebrow">{tr("Church Studio · from White Oak Media, the team behind ProDeck")}</span>
          <h1>
            {tr("Your church's new website, ")}<em>{tr("ready in about two minutes.")}</em>
          </h1>
          <p className="ws-lead">{tr("Someone finds your church on Google, taps Plan a Visit, gets a warm welcome and a reminder, and you meet them Sunday. Church Studio does all of it.")}</p>
          <form
            className="ws-form"
            onSubmit={(e) => {
              e.preventDefault();
              go();
            }}
          >
            <label htmlFor="ws-site" className="sr-only">
              {tr("Your church's website, or its name if it doesn't have one")}
            </label>
            <input
              id="ws-site"
              className="ws-input"
              value={v}
              onChange={(e) => {
                setV(e.target.value);
                setShort(false);
              }}
              placeholder={tr("Your church's website or name")}
              autoComplete="off"
              spellCheck={false}
            />
            <button className="btn primary ws-go" type="submit">
              {tr("See my new site")}
            </button>
          </form>
          {short && <p className="ws-note">{tr("Type your church's website, or its full name.")}</p>}
          <div className="ws-fine">
            <button className="ws-rating" onClick={() => openExternal(REVIEWS)} title={tr("White Oak Media's reviews on Google")}>
              <strong>5.0</strong>
              <Stars />
              <span>{tr("on Google")}</span>
            </button>
            <span>{tr("14 days free · No card · Plans from $39 a month ·")}</span>
            <button className="link-btn" onClick={() => openExternal(SIGN_IN)}>
              {tr("Sign in")}
            </button>
          </div>
        </div>
        <Shot src={editorHome} alt={tr("Church Studio's editor: a church's home page open for editing, with its pages listed on the left and Publish at the top right")} address="studio.whiteoakmedia.io/editor" />
        <ol className="ws-journey" aria-label={tr("What Church Studio does")}>
          {JOURNEY.map((j, i) => (
            <li key={j}>
              <span className="ws-n">{i + 1}</span>
              {j}
            </li>
          ))}
        </ol>
      </section>

      <section className="ws-how">
        <div className="ws-how-text">
          <h2>{tr("Three steps, and we do the middle one.")}</h2>
          <ol className="ws-steps">
            <li>
              <strong>{tr("Tell us your website, or just your name.")}</strong>
              <p>{tr("Have a site? Type its address. No website yet? Type your church's name. Nothing to download, no card.")}</p>
            </li>
            <li>
              <strong>{tr("We build it in about two minutes.")}</strong>
              <p>{tr("From an old site we bring over your words, photos, staff and events. Starting fresh, you pick a design and we set up every page a church needs.")}</p>
            </li>
            <li>
              <strong>{tr("You check it and make it yours.")}</strong>
              <p>{tr("Click any words to change them, swap a photo, then publish. Anyone on your team can keep it current.")}</p>
            </li>
          </ol>
        </div>
        <figure className="ws-pic">
          <img src={signup} alt={tr("Church Studio signup: the church's name on the left, its new home page building live on the right")} loading="lazy" />
          <figcaption>{tr("The real signup, not a mock up: the new home page builds live beside the form.")}</figcaption>
        </figure>
      </section>

      <section className="ws-designs">
        <div className="ws-designs-head">
          <h2>{tr("Start from a design that already looks like you.")}</h2>
          <button className="btn" onClick={() => openExternal(DEMO)}>
            {tr("See a demo site")}
          </button>
        </div>
        <ul className="ws-design-grid">
          {DESIGNS.map(([name, src]) => (
            <li key={name}>
              <img src={src} alt="" loading="lazy" />
              <span>{name}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="ws-feature">
        <div className="ws-feature-text">
          <span className="ws-tag">{tr("The part nobody else has")}</span>
          <h2>{tr("It tells you who visited, and helps them come back.")}</h2>
          <p>{tr("The Welcome Mat, a button on every page, lets a guest plan a visit, ask a question or request prayer. Then guest follow up takes over: a welcome goes out right away, a few friendly emails follow in your church's voice, and you can see each guest's road from your website to Sunday.")}</p>
          <ul className="ws-checks">
            <li>{tr("Guests reach out right on the site, no buried contact form")}</li>
            <li>{tr("A welcome right away, then warm follow up so nobody slips through")}</li>
            <li>{tr("Every guest in one inbox: reply, then mark them connected")}</li>
          </ul>
        </div>
        <figure className="ws-pic">
          <img src={visitorsRoad} alt={tr("The Visitors road in Church Studio: from finding the website, to a welcome email, to walking in on Sunday")} loading="lazy" />
        </figure>
      </section>

      <section className="ws-features">
        <article className="ws-card">
          <span className="ws-tag">{tr("Sermons on autopilot")}</span>
          <h3>{tr("Post to YouTube. Your website updates itself.")}</h3>
          <p>{tr("Connect your channel once and every new message gets its own sermon page, thumbnail and all. Upload the audio and it's a podcast episode on Apple and Spotify.")}</p>
        </article>
        <article className="ws-card ws-pco">
          <span className="ws-tag">{tr("Planning Center, built in")}</span>
          <h3>{tr("Already in Planning Center? Your website keeps itself in sync.")}</h3>
          <p>{tr("Connect once and your events and groups flow from Planning Center to your site, updating on their own every day. No double entry, no stale calendar. Included on every plan.")}</p>
        </article>
        <article className="ws-card ws-phone">
          <img src={phoneEditor} alt={tr("Editing a church home page in Church Studio on a phone")} loading="lazy" />
          <div>
            <span className="ws-tag">{tr("On your phone too")}</span>
            <h3>{tr("Editing a volunteer can't break.")}</h3>
            <p>{tr("Change the words or a photo from a phone, right on the page.")}</p>
          </div>
        </article>
      </section>

      <section className="ws-end">
        <div>
          <strong>{tr("ProDeck is free because White Oak Media builds church websites.")}</strong>
          <p className="muted">{tr("Church Studio is how a church your size gets one. Want a hand getting set up?")}</p>
        </div>
        <div className="ws-end-actions">
          <button className="btn" onClick={() => openExternal(CALL)}>
            {tr("Book a free 20 minute call")}
          </button>
          <button className="btn primary" onClick={go}>
            {tr("See my new site")}
          </button>
        </div>
      </section>
    </div>
  );
}
