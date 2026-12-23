import lightInk from "../assets/wom/wom-logo-light-ink.png";
import darkInk from "../assets/wom/wom-logo-dark-ink.png";
import { openExternal } from "../lib/openExternal";
import { showTips, tipUrl } from "../lib/tip";
import { tr } from "../lib/i18n";

// Bottom of the sidebar: who gives ProDeck away. The logo opens
// whiteoakmedia.io in the browser (the app's own window never navigates).

const SITE = "https://whiteoakmedia.io/?utm_source=prodeck&utm_medium=app&utm_campaign=sidebar";

export function GiftCredit() {
  return (
    <>
    <a
      className="gift"
      href={SITE}
      onClick={(e) => {
        e.preventDefault();
        openExternal(SITE);
      }}
      title="whiteoakmedia.io"
    >
      <span className="gift-line">{tr("A gift to every church from")}</span>
      <img className="gift-logo gift-logo-light" src={lightInk} alt="White Oak Media" />
      <img className="gift-logo gift-logo-dark" src={darkInk} alt="" aria-hidden="true" />
    </a>
    {showTips() && (
      <button className="link-btn gift-tip" onClick={() => openExternal(tipUrl())}>
        {tr("Support ProDeck")}
      </button>
    )}
    </>
  );
}
