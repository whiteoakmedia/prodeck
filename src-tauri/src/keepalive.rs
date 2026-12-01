//! "Keep ProDeck running": start at login, relaunch after a crash, and don't
//! let the machine fall asleep mid-service. A booth computer has to survive
//! unattended; the DMG install used to get none of this.
//!
//! Two platform implementations behind one API:
//!   * macOS — a per-user LaunchAgent plus `caffeinate` bound to our own pid.
//!   * Windows — an HKCU Run entry plus SetThreadExecutionState.
//!
//! ⚠️ The Windows path has never been compiled or run. Cross-compiling from
//! macOS stops at a C dependency that needs the MSVC toolchain, so it cannot
//! even be type-checked here. Treat it as a starting point that needs a
//! Windows machine, not as working code. macOS is unaffected either way: every
//! platform call is behind #[cfg].

use serde_json::{json, Value};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

pub const LABEL: &str = "com.prodeck.watchdog";

/// What the sleep guard holds onto. macOS keeps the `caffeinate` child so it
/// dies with us; Windows just flips a thread flag, so there is nothing to hold.
#[cfg(target_os = "macos")]
pub type AwakeGuard = std::process::Child;
/// Windows keeps the sender for the thread that holds the execution-state flag:
/// the flag is per-THREAD and Windows drops it the moment that thread ends, so
/// the request has to be owned by a thread that stays alive. Dropping this
/// sender is what tells that thread to release it and exit.
#[cfg(windows)]
pub type AwakeGuard = std::sync::mpsc::Sender<()>;
#[cfg(not(any(target_os = "macos", windows)))]
pub type AwakeGuard = ();

pub struct KeepAwake(pub Mutex<Option<AwakeGuard>>);

fn current_exe() -> String {
    std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default()
}

// ===========================================================================
// macOS
// ===========================================================================
#[cfg(target_os = "macos")]
mod platform {
    use super::*;
    use std::path::PathBuf;
    use std::process::Command;

    /// Where a booth install must live for the watchdog to have a stable path.
    pub const INSTALL_HINT: &str = "Move ProDeck to your Applications folder first — the watchdog needs a permanent path to relaunch.";

    pub fn in_install_dir(exe: &str) -> bool {
        exe.starts_with("/Applications/")
    }

    /// Started by the watchdog. Apps opened from Finder also have launchd as
    /// their parent, so the watchdog says so itself.
    pub fn under_supervisor() -> bool {
        std::env::var_os("PRODECK_LAUNCHD").is_some()
    }

    fn plist_path() -> Option<PathBuf> {
        dirs::home_dir().map(|h| h.join("Library/LaunchAgents").join(format!("{LABEL}.plist")))
    }

    fn uid() -> String {
        String::from_utf8_lossy(
            &Command::new("/usr/bin/id").arg("-u").output().map(|o| o.stdout).unwrap_or_default(),
        )
        .trim()
        .to_string()
    }

    fn launchctl(args: &[&str]) -> Result<(), String> {
        let out = Command::new("/bin/launchctl").args(args).output().map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
        }
    }

    /// The .app around an executable inside one (…/ProDeck.app/Contents/MacOS/prodeck).
    pub fn bundle_of(exe: &str) -> Option<String> {
        let p = std::path::Path::new(exe);
        let app = p.parent()?.parent()?.parent()?;
        (app.extension()? == "app").then(|| app.display().to_string())
    }

    /// What the installed job starts: the app it opens (current jobs), or the
    /// program it runs (jobs written before 0.9.133).
    pub fn installed_program() -> Option<String> {
        let txt = std::fs::read_to_string(plist_path()?).ok()?;
        let i = txt.find("<key>ProgramArguments</key>")?;
        let rest = &txt[i..];
        let end = rest.find("</array>")?;
        let strings: Vec<&str> = rest[..end]
            .split("<string>")
            .skip(1)
            .filter_map(|x| x.split("</string>").next())
            .collect();
        strings.last().map(|x| unescape(x))
    }

    fn unescape(x: &str) -> String {
        x.replace("&apos;", "'").replace("&quot;", "\"").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
    }

    fn escape(x: &str) -> String {
        x.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
    }

    /// The flag a deliberate Quit leaves, so the watchdog lets it stay quit.
    pub fn quit_flag() -> PathBuf {
        crate::settings::data_dir().join(".quit-by-hand")
    }

    /// The watchdog opens ProDeck the way Finder does and waits for it, rather
    /// than running the program inside the app. Run directly, macOS doesn't
    /// see it as ProDeck: it can't ask for Local Network access, and a block
    /// it records then sticks to that build, cutting ProDeck off from
    /// ProPresenter, switchers and desks. A Quit leaves a flag and stays quit;
    /// a crash or an update's restart doesn't, and the watchdog reopens it.
    pub fn install(exe: &str) -> Result<(), String> {
        write_only(exe)?;
        let path = plist_path().ok_or("no home directory")?;
        let domain = format!("gui/{}", uid());
        let p = path.to_str().unwrap_or("");
        let _ = launchctl(&["bootout", &domain, p]);
        // If ProDeck is already open, the watchdog just waits on this copy.
        launchctl(&["bootstrap", &domain, p]).or_else(|e| if e.contains("already") { Ok(()) } else { Err(e) })
    }

    /// Write the job without loading it.
    pub fn write_only(exe: &str) -> Result<(), String> {
        let path = plist_path().ok_or("no home directory")?;
        let app = bundle_of(exe).ok_or("ProDeck isn't running from an app bundle")?;
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let flag = quit_flag();
        // $1 is the quit flag, $2 the app (see the arguments below).
        let script = r#"F="$1"; rm -f "$F"; /usr/bin/open -W -a "$2" --env PRODECK_LAUNCHD=1 || exit 1; if [ -f "$F" ]; then rm -f "$F"; exit 0; fi; exit 1"#;
        let plist = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <!-- Written by ProDeck (Settings, Reliability). Opens ProDeck at login and
       reopens it within about 10 seconds of a crash. A deliberate Quit stays quit. -->
  <key>Label</key><string>{LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>-c</string>
    <string>{script}</string>
    <string>prodeck-watchdog</string>
    <string>{flag}</string>
    <string>{app}</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>10</integer>
</dict>
</plist>
"#,
            script = escape(script),
            flag = escape(&flag.display().to_string()),
            app = escape(&app),
        );
        std::fs::write(&path, plist).map_err(|e| e.to_string())
    }

    pub fn uninstall() -> Result<(), String> {
        let path = plist_path().ok_or("no home directory")?;
        let _ = launchctl(&["bootout", &format!("gui/{}/{LABEL}", uid())]);
        if path.exists() {
            std::fs::remove_file(&path).map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    pub fn relaunch() -> Result<(), String> {
        let path = plist_path().ok_or("no home directory")?;
        if !path.exists() {
            return Err("Turn on Keep ProDeck running first.".into());
        }
        let domain = format!("gui/{}", uid());
        let _ = launchctl(&["bootstrap", &domain, path.to_str().unwrap_or("")]);
        launchctl(&["kickstart", "-k", &format!("{domain}/{LABEL}")])
    }

    /// `caffeinate -is -w <our pid>` blocks idle and system sleep for exactly as
    /// long as this process lives, and dies with it — nothing left behind.
    /// Display sleep is deliberately still allowed; a booth screen may dim.
    pub fn wake_on(slot: &mut Option<AwakeGuard>) {
        if slot.is_some() {
            return;
        }
        match Command::new("/usr/bin/caffeinate")
            .args(["-is", "-w", &std::process::id().to_string()])
            .spawn()
        {
            Ok(child) => {
                *slot = Some(child);
                crate::diag::log("[keepalive] sleep guard on");
            }
            Err(e) => crate::diag::log(format!("[keepalive] caffeinate failed: {e}")),
        }
    }

    pub fn wake_off(slot: &mut Option<AwakeGuard>) {
        if let Some(mut child) = slot.take() {
            let _ = child.kill();
            let _ = child.wait();
            crate::diag::log("[keepalive] sleep guard off");
        }
    }
}

// ===========================================================================
// Windows  — WRITTEN BUT NEVER COMPILED. See the module note above.
// ===========================================================================
#[cfg(windows)]
mod platform {
    use super::*;

    pub const INSTALL_HINT: &str =
        "Move ProDeck to Program Files (or another permanent folder) first — the watchdog needs a path that won't move.";

    /// On Windows there is no single blessed install directory the way
    /// /Applications is on macOS, so the only thing that actually matters is
    /// that the path is stable. Downloads and temp folders are not.
    pub fn in_install_dir(exe: &str) -> bool {
        let low = exe.to_ascii_lowercase();
        // `target\debug` and `target\release` matter as much as Downloads: a
        // dev build that registers itself points the Run key at a path
        // `cargo clean` deletes, and the machine then fails to start ProDeck
        // at login forever after.
        !(low.contains("\\downloads\\")
            || low.contains("\\temp\\")
            || low.contains("\\appdata\\local\\temp")
            || low.contains("\\target\\debug\\")
            || low.contains("\\target\\release\\"))
    }

    /// Windows has no launchd equivalent that supervises a GUI app, so a Run
    /// entry gives start-at-login but NOT crash-relaunch. The UI is told this
    /// via `supervises` so it can't promise something Windows won't do.
    pub fn under_supervisor() -> bool {
        false
    }

    const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";

    fn reg(args: &[&str]) -> Result<String, String> {
        // Full path, not PATH lookup, and no console window — the Reliability
        // panel calls this on open and after every change, and each spawn from
        // a GUI process otherwise flashes a black cmd window.
        let exe = std::env::var("SystemRoot")
            .map(|r| format!(r"{r}\System32\reg.exe"))
            .unwrap_or_else(|_| "reg".into());
        let out = crate::diag::command(&exe).args(args).output().map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(String::from_utf8_lossy(&out.stdout).to_string())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
        }
    }

    pub fn installed_program() -> Option<String> {
        let out = reg(&["query", RUN_KEY, "/v", "ProDeck"]).ok()?;
        // `reg query` prints:  ProDeck    REG_SZ    "C:\...\ProDeck.exe"
        let line = out.lines().find(|l| l.contains("ProDeck"))?;
        // Split on the type column rather than the literal "REG_SZ": a value
        // written as REG_EXPAND_SZ (by anything other than us) does not contain
        // "REG_SZ" as a substring, and the old split reported "not installed"
        // while leaving an entry the UI then couldn't remove.
        let val = line
            .split_once("REG_EXPAND_SZ")
            .or_else(|| line.split_once("REG_SZ"))
            .map(|(_, rest)| rest)?
            .trim();
        Some(val.trim_matches('"').to_string())
    }

    pub fn install(exe: &str) -> Result<(), String> {
        reg(&["add", RUN_KEY, "/v", "ProDeck", "/t", "REG_SZ", "/d", exe, "/f"]).map(|_| ())
    }

    pub fn uninstall() -> Result<(), String> {
        match reg(&["delete", RUN_KEY, "/v", "ProDeck", "/f"]) {
            Ok(_) => Ok(()),
            // Deleting something that isn't there is the desired end state.
            Err(e) if e.to_lowercase().contains("unable to find") => Ok(()),
            Err(e) => Err(e),
        }
    }

    pub fn relaunch() -> Result<(), String> {
        Err("On Windows, quit and reopen ProDeck to restart it.".into())
    }

    // SetThreadExecutionState keeps the machine awake for as long as the thread
    // that called it is alive, and Windows clears it when the process exits —
    // the same "nothing left behind" property as caffeinate.
    //
    // "as long as the THREAD is alive" is the whole difficulty. Setting the flag
    // from the command handler would tie the booth's sleep guard to whatever
    // thread Tauri happened to dispatch that call on: the moment it returned to
    // the pool the request would be dropped, the machine would sleep mid-service,
    // and the UI would still be showing "sleep guard on". So the flag is owned
    // by a thread of our own that does nothing but hold it and wait to be told
    // to stop. Verify on the machine with `powercfg /requests`: the SYSTEM
    // section must name ProDeck.exe.
    const ES_CONTINUOUS: u32 = 0x8000_0000;
    const ES_SYSTEM_REQUIRED: u32 = 0x0000_0001;

    #[link(name = "kernel32")]
    extern "system" {
        fn SetThreadExecutionState(flags: u32) -> u32;
    }

    pub fn wake_on(slot: &mut Option<AwakeGuard>) {
        if slot.is_some() {
            return;
        }
        let (tx, rx) = std::sync::mpsc::channel::<()>();
        std::thread::Builder::new()
            .name("prodeck-keepawake".into())
            .spawn(move || {
                // SAFETY: a documented kernel32 call taking a bitflag and
                // returning the previous state. No pointers, no allocation.
                unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) };
                // Blocks until the sender is dropped (wake_off, or shutdown).
                // The return value is deliberately ignored: either message or
                // disconnect means "release it".
                let _ = rx.recv();
                // SAFETY: as above — clears our request, restoring normal sleep.
                unsafe { SetThreadExecutionState(ES_CONTINUOUS) };
            })
            .ok();
        // The previous-state return is NOT checked for zero. Zero is a plausible
        // answer for a thread that has never called it, and treating that as
        // failure meant the slot was never filled, so the toggle could never
        // latch on however many times it was pressed.
        *slot = Some(tx);
        crate::diag::log("[keepalive] sleep guard on");
    }

    pub fn wake_off(slot: &mut Option<AwakeGuard>) {
        if slot.take().is_some() {
            // Dropping the sender wakes the holder thread, which clears the
            // flag and exits.
            crate::diag::log("[keepalive] sleep guard off");
        }
    }
}

// ===========================================================================
// Anything else (Linux, etc.): compile, and say honestly that it does nothing.
// ===========================================================================
#[cfg(not(any(target_os = "macos", windows)))]
mod platform {
    use super::*;
    pub const INSTALL_HINT: &str = "Keeping ProDeck running isn't supported on this platform yet.";
    pub fn in_install_dir(_exe: &str) -> bool {
        false
    }
    pub fn under_supervisor() -> bool {
        false
    }
    pub fn installed_program() -> Option<String> {
        None
    }
    pub fn install(_exe: &str) -> Result<(), String> {
        Err(INSTALL_HINT.into())
    }
    pub fn uninstall() -> Result<(), String> {
        Ok(())
    }
    pub fn relaunch() -> Result<(), String> {
        Err(INSTALL_HINT.into())
    }
    pub fn wake_on(_slot: &mut Option<AwakeGuard>) {}
    pub fn wake_off(_slot: &mut Option<AwakeGuard>) {}
}

// ===========================================================================
// Shared API
// ===========================================================================

pub fn status_value(app: &AppHandle) -> Value {
    let exe = current_exe();
    let installed = platform::installed_program();
    #[cfg(target_os = "macos")]
    let matches = installed.is_some() && (installed.as_deref() == Some(exe.as_str()) || installed == platform::bundle_of(&exe));
    #[cfg(not(target_os = "macos"))]
    let matches = installed.as_deref() == Some(exe.as_str());
    let awake = app
        .try_state::<KeepAwake>()
        .map(|k| k.0.lock().unwrap_or_else(|p| p.into_inner()).is_some())
        .unwrap_or(false);
    json!({
        "installed": installed.is_some(),
        "program": installed,
        "matchesCurrent": matches,
        "underLaunchd": platform::under_supervisor(),
        "inApplications": platform::in_install_dir(&exe),
        "exe": exe,
        "keepAwake": awake,
        // Whether this platform can relaunch after a CRASH, or only start at
        // login. macOS can; a Windows Run key cannot, and the UI must not
        // claim otherwise.
        "supervises": cfg!(target_os = "macos"),
        "installHint": platform::INSTALL_HINT,
    })
}

#[tauri::command]
pub fn keepalive_status(app: AppHandle) -> Value {
    status_value(&app)
}

#[tauri::command]
pub fn keepalive_install(app: AppHandle) -> Result<Value, String> {
    let exe = current_exe();
    if !platform::in_install_dir(&exe) {
        return Err(platform::INSTALL_HINT.into());
    }
    platform::install(&exe)?;
    crate::diag::log(format!("[keepalive] installed for {exe}"));
    Ok(status_value(&app))
}

#[tauri::command]
pub fn keepalive_uninstall(app: AppHandle) -> Result<Value, String> {
    platform::uninstall()?;
    crate::diag::log("[keepalive] removed");
    Ok(status_value(&app))
}

/// Watchdogs set up before 0.9.133 ran the program inside the app directly,
/// which macOS doesn't treat as ProDeck for Local Network access. Rewrite
/// them at launch. Reloaded now when it's safe (this copy wasn't started by
/// it); otherwise the new one takes over at the next login.
pub fn upgrade_old_watchdog() {
    #[cfg(target_os = "macos")]
    {
        let Some(prog) = platform::installed_program() else { return };
        if !prog.ends_with("/Contents/MacOS/prodeck") {
            return;
        }
        let exe = current_exe();
        if !platform::in_install_dir(&exe) {
            return;
        }
        // Started by the old job itself (launchd names it in XPC_SERVICE_NAME):
        // reloading it now would stop this copy, so only rewrite the file.
        let by_old_job = std::env::var("XPC_SERVICE_NAME").map(|v| v == LABEL).unwrap_or(false);
        let res = if by_old_job || platform::under_supervisor() { platform::write_only(&exe) } else { platform::install(&exe) };
        crate::diag::log(format!("[keepalive] upgraded the watchdog to open ProDeck as an app: {res:?}"));
    }
}

/// A deliberate Quit: tell the watchdog to leave ProDeck closed.
pub fn note_quit_by_hand() {
    #[cfg(target_os = "macos")]
    {
        let _ = std::fs::write(platform::quit_flag(), b"quit");
    }
}

/// Hand this process to the supervisor now, so it owns the app from here.
#[tauri::command]
pub fn keepalive_relaunch(app: AppHandle) -> Result<(), String> {
    platform::relaunch()?;
    crate::diag::log("[keepalive] relaunching under the watchdog");
    let _ = app;
    std::thread::spawn(|| {
        std::thread::sleep(std::time::Duration::from_millis(400));
        crate::lighting::flush_port();
        std::process::exit(0);
    });
    Ok(())
}

pub fn set_keep_awake(app: &AppHandle, on: bool) {
    let Some(state) = app.try_state::<KeepAwake>() else { return };
    let mut g = state.0.lock().unwrap_or_else(|p| p.into_inner());
    if on {
        platform::wake_on(&mut g);
    } else {
        platform::wake_off(&mut g);
    }
}

#[tauri::command]
pub fn keep_awake_set(on: bool, app: AppHandle) -> Result<Value, String> {
    set_keep_awake(&app, on);
    {
        let st = app.state::<crate::settings::SettingsState>();
        let to_save = {
            let mut s = st.lock().unwrap_or_else(|p| p.into_inner());
            s.keep_awake = on;
            s.clone()
        };
        crate::settings::save(&to_save)?;
    }
    Ok(status_value(&app))
}
