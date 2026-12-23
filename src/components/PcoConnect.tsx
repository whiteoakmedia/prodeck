import { useCallback, useEffect, useRef, useState } from "react";
import {
  IS_WEB,
  on,
  getSettings,
  updateSettings,
  pcoOauthBegin,
  pcoOauthDisconnect,
  pcoOauthStatus,
  type PcoOauthStatus,
} from "../lib/tauri";
import { tr } from "../lib/i18n";

/**
 * Connecting ProDeck to Planning Center.
 *
 * Two routes, deliberately unequal in prominence. **Sign in** is the OAuth
 * flow (see src-tauri/src/pcoauth.rs): the operator clicks a button, approves
 * ProDeck on Planning Center's own page, and no password or long-lived secret
 * is ever typed into or stored by this app. **Use a token instead** is the
 * original Application ID + Secret pair — still supported, because every
 * install that predates this is running on one and because a church may not
 * have an Organization Administrator handy to register an application.
 *
 * Shared by the Planning Center page and the first-run walkthrough so the two
 * can't drift into describing different setups, which is how the old
 * eight-step token instructions ended up written out twice.
 */

export function PcoConnect({
  onConnected,
  compact = false,
}: {
  /** Called once a connection is verified, by either route. */
  onConnected: (who: string) => void | Promise<void>;
  /** Drop the surrounding card chrome — the walkthrough draws its own. */
  compact?: boolean;
}) {
  const [st, setSt] = useState<PcoOauthStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [clientId, setClientId] = useState("");
  const [appId, setAppId] = useState("");
  const [secret, setSecret] = useState("");
  const onConnectedRef = useRef(onConnected);
  onConnectedRef.current = onConnected;

  const refresh = useCallback(async () => {
    try {
      setSt(await pcoOauthStatus());
    } catch {
      // Desktop-only command. On a phone or kiosk it simply isn't there, and
      // the panel below falls back to explaining where to do this instead.
      setSt(null);
    }
  }, []);

  useEffect(() => {
    if (!IS_WEB) void refresh();
  }, [refresh]);

  // The browser half of the flow finishes out of band: Planning Center
  // redirects to a loopback listener in the Rust side, which emits this.
  useEffect(() => {
    const p = on<{ ok: boolean; who?: string; error?: string }>("pco:oauth", (e) => {
      setWaiting(false);
      setBusy(false);
      if (e.ok) {
        setMsg("");
        void refresh();
        void onConnectedRef.current(e.who || tr("Connected"));
      } else {
        setMsg(e.error || tr("Sign-in didn't complete."));
      }
    });
    return () => void p.then((f) => f());
  }, [refresh]);

  if (IS_WEB) {
    return (
      <p className="hint">
        {tr("Planning Center is connected at the booth computer, not from a browser — signing in needs ProDeck itself. Open ProDeck on the booth Mac or PC and use ")}<strong>{tr("Planning Center → Connect")}</strong>.
      </p>
    );
  }

  async function connect() {
    setBusy(true);
    setMsg("");
    try {
      await pcoOauthBegin();
      setWaiting(true);
      setMsg("");
    } catch (e) {
      setBusy(false);
      setMsg(String(e));
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await pcoOauthDisconnect();
      await refresh();
      setMsg("");
    } finally {
      setBusy(false);
    }
  }

  async function saveClientId() {
    setBusy(true);
    try {
      const s = await getSettings();
      await updateSettings({ ...s, pco_client_id: clientId.trim() });
      await refresh();
      setMsg("");
    } catch (e) {
      setMsg(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveToken() {
    setBusy(true);
    setMsg(tr("Checking…"));
    try {
      const s = await getSettings();
      await updateSettings({ ...s, pco_app_id: appId.trim(), pco_secret: secret.trim() });
      await onConnectedRef.current(tr("Connected"));
      setMsg("");
    } catch (e) {
      setMsg(String(e));
    } finally {
      setBusy(false);
    }
  }

  const body = (
    <>
      {st?.connected ? (
        <div className="pco-connected">
          <p className="ob-ok" style={{ marginTop: 0 }}>
            {tr("✓ Connected to Planning Center")}{st.who ? tr` as ${st.who}` : ""}.
          </p>
          <p className="hint">
            {tr("ProDeck can read your plans and your team, and nothing else. Revoke it any time from your Planning Center account, or here.")}
          </p>
          <button className="btn ghost small" disabled={busy} onClick={disconnect}>
            {tr("Disconnect")}
          </button>
        </div>
      ) : st?.configured ? (
        <>
          <p className="hint" style={{ marginTop: 0 }}>
            {tr("You'll sign in on Planning Center's own page and approve ProDeck for")}
            <strong> Services</strong>{tr(" and ")}<strong>People</strong>{tr(". Your password is never typed into ProDeck.")}
          </p>
          <button className="btn primary lg" disabled={busy} onClick={connect}>
            {waiting ? tr("Waiting for your browser…") : tr("Connect Planning Center")}
          </button>
          {waiting && (
            <p className="hint">
              {tr("A Planning Center tab has opened in your browser. ")}<strong>{tr("Finish signing in there")}</strong>{tr(" — including any login code Planning Center emails or texts you; that goes in the browser, not here. Once you approve ProDeck, this page fills in on its own. Nothing is typed into ProDeck.")}
            </p>
          )}
        </>
      ) : (
        <RegisterApp
          st={st}
          clientId={clientId}
          setClientId={setClientId}
          busy={busy}
          onSave={saveClientId}
        />
      )}

      {msg && <p className={msg === tr("Checking…") ? "hint" : "error"}>{msg}</p>}

      {!st?.connected && !showToken && (
        <div className="pco-token-fallback">
          <p className="hint" style={{ marginBottom: 6 }}>
            {tr("Have an ")}<strong>{tr("Application ID and Secret")}</strong>{tr(" from Planning Center's developer page instead?")}
          </p>
          <button className="btn" onClick={() => setShowToken(true)}>
            {tr("Use a Personal Access Token")}
          </button>
        </div>
      )}
      {!st?.connected && showToken && (
        <div className="pco-token-fallback pco-token-open">
          <p className="hint">
            {tr("Paste both halves from ")}<code>api.planningcenteronline.com</code>{tr(" → Developers → Personal Access Tokens. A token carries that person's full Planning Center access and never expires, so signing in above is the safer option where you have it.")}
          </p>
          <label className="field">
            <span>Application ID</span>
            <input className="input" autoComplete="off" value={appId} onChange={(e) => setAppId(e.target.value)} />
          </label>
          <label className="field">
            <span>Secret</span>
            <input className="input" type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} />
          </label>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn primary" disabled={busy || !appId.trim() || !secret.trim()} onClick={saveToken}>
              {tr("Save token")}
            </button>
            <button className="btn ghost" onClick={() => setShowToken(false)}>
              {tr("Back to sign-in")}
            </button>
          </div>
        </div>
      )}
    </>
  );

  if (compact) return <div className="pco-connect">{body}</div>;
  return (
    <div className="card connect-card pco-connect">
      <div className="card-head">
        <h3>{tr("Connect Planning Center")}</h3>
      </div>
      {body}
    </div>
  );
}

/**
 * Shown when no OAuth application is configured — either ProDeck's own isn't
 * baked into this build, or the church chose to run their own. Registering one
 * is a five-minute job, but only an Organization Administrator can do it
 * (Planning Center's rule since March 2023), so say so up front rather than
 * letting someone get four steps in and hit a wall.
 */
function RegisterApp({
  st,
  clientId,
  setClientId,
  busy,
  onSave,
}: {
  st: PcoOauthStatus | null;
  clientId: string;
  setClientId: (v: string) => void;
  busy: boolean;
  onSave: () => void;
}) {
  const uris = st?.redirect_uris ?? [];
  return (
    <>
      <p className="hint" style={{ marginTop: 0 }}>
        {tr("To sign in, ProDeck needs a Planning Center ")}<em>{tr("application")}</em>{tr(" to sign in through. A ")}<strong>Organization Administrator</strong>{tr(" creates it once, in about five minutes:")}
      </p>
      <ol className="pco-register-steps">
        <li>
          {tr("Go to ")}<code>api.planningcenteronline.com</code> → <strong>Developers</strong>{" "}
          → <strong>My Applications</strong> → <strong>New Application</strong>.
        </li>
        <li>
          {tr("Name it ")}<strong>ProDeck</strong>{tr(" and set the type to")}{" "}
          <strong>Public</strong>{tr(". A public application has no secret — that's correct and intended.")}
        </li>
        <li>
          {tr("Paste all three of these as its ")}<strong>Redirect URIs</strong>:
          <pre className="pco-redirects">{uris.join("\n")}</pre>
        </li>
        <li>{tr("Save, then copy the ")}<strong>Client ID</strong>{tr(" it shows you.")}</li>
      </ol>
      <label className="field">
        <span>Client ID</span>
        <input
          className="input"
          autoComplete="off"
          placeholder={tr("Paste the Client ID")}
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
        />
      </label>
      <button className="btn primary" disabled={busy || !clientId.trim()} onClick={onSave}>
        {tr("Save")}
      </button>
    </>
  );
}
