import { useEffect, useState } from "react";
import privacyText from "../../docs/PRIVACY.md?raw";
import { Markdown } from "../lib/markdown";
import { tr } from "../lib/i18n";

// Settings → About: the privacy notice and the third-party licence notices,
// readable offline inside the app (the notices file ships with it).

export type LegalKind = "privacy" | "licences";

export function LegalDialog({ kind, onClose }: { kind: LegalKind; onClose: () => void }) {
  const [notices, setNotices] = useState<string | null>(null);
  useEffect(() => {
    if (kind !== "licences") return;
    fetch("/THIRD_PARTY_NOTICES.txt")
      .then((r) => (r.ok ? r.text() : Promise.reject(r.status)))
      .then(setNotices)
      .catch(() => setNotices(tr("The notices file is missing from this build. It's at github.com/whiteoakmedia/prodeck/blob/master/public/THIRD_PARTY_NOTICES.txt")));
  }, [kind]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  return (
    <div className="wz-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="legal" role="dialog" aria-modal="true" aria-label={kind === "privacy" ? tr("Privacy") : tr("Licences")}>
        <div className="legal-head">
          <h3>{kind === "privacy" ? tr("Privacy") : tr("Licences and trademarks")}</h3>
          <button className="btn small ghost" onClick={onClose}>
            {tr("Close")}
          </button>
        </div>
        <div className="legal-body">
          {kind === "privacy" ? (
            <div className="legal-md">
              <Markdown text={privacyText} />
            </div>
          ) : (
            <pre className="legal-pre">{notices ?? tr("Loading…")}</pre>
          )}
        </div>
      </div>
    </div>
  );
}
