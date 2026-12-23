import { askConfirm } from "../lib/dialogs";
import { LANGUAGES, language, saveLanguage, tr, type Language } from "../lib/i18n";

/** Picks the language for this device. ProDeck reloads to show it. */
export function LanguageSelect({ unsaved = false }: { unsaved?: boolean }) {
  return (
    <select
      className="input"
      aria-label={tr("Language")}
      value={language()}
      onChange={async (e) => {
        const next = e.target.value as Language;
        const ask = unsaved
          ? tr("Change the language? ProDeck reloads, and your unsaved settings are lost.")
          : tr("Change the language? ProDeck reloads to show it.");
        if (!(await askConfirm(ask, tr("Change")))) return;
        saveLanguage(next);
        // A ?lang= in the address would win over the choice just made.
        const url = new URL(window.location.href);
        url.searchParams.delete("lang");
        window.history.replaceState(null, "", url);
        window.location.reload();
      }}
    >
      {LANGUAGES.map((l) => (
        <option key={l.id} value={l.id}>{l.label}</option>
      ))}
    </select>
  );
}
