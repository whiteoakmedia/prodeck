//! Chroma-Q Vista 3 lighting desk: dashboard buttons that fire it.
//!
//! Two ways in, picked per button by what it does:
//! - OSC (Vista 3 R5 and newer, File > Preferences > OSC). Presses a playback
//!   button on a virtual EX, an Action Grid cell, the super playback, or sets the
//!   grand master. A press is the address with 1, then the same address with 0.
//! - MIDI Show Control on a MIDI output (Vista: Preferences > MIDI Input). The
//!   only way to go to a SPECIFIC cue in a specific cuelist; also releases a
//!   cuelist, fires a snapshot, blacks out and restores.
//!
//! Buttons live in settings (`vista_buttons`) and are pressed by index, so a
//! phone with the control grant can only press what the booth set up.
//! Fire and forget: neither path tells us Vista heard it.

use crate::settings::{Settings, VistaButton};
use rosc::{encoder, OscMessage, OscPacket, OscType};
use std::time::Duration;

/// MSC lighting command numbers (MIDI Show Control 1.0).
const GO: u8 = 0x01;
const FIRE: u8 = 0x07;
const ALL_OFF: u8 = 0x08;
const RESTORE: u8 = 0x09;
const RESET: u8 = 0x0A;
const GO_OFF: u8 = 0x0B;

/// One MSC message: F0 7F <device> 02 (MSC) 01 (lighting) <cmd> <data> F7.
pub fn msc(device: u8, cmd: u8, data: &[u8]) -> Vec<u8> {
    let mut m = vec![0xF0, 0x7F, device & 0x7F, 0x02, 0x01, cmd];
    m.extend_from_slice(data);
    m.push(0xF7);
    m
}

/// A cue or cuelist number as MSC carries it: ASCII digits and at most one dot.
fn number(s: &str, what: &str) -> Result<String, String> {
    let t = s.trim();
    let ok = !t.is_empty()
        && t.len() <= 9
        && t.chars().all(|c| c.is_ascii_digit() || c == '.')
        && t.matches('.').count() <= 1
        && !t.starts_with('.')
        && !t.ends_with('.');
    if ok { Ok(t.to_string()) } else { Err(format!("The {what} number should look like 3 or 2.5")) }
}

/// What one button sends.
#[derive(Debug, PartialEq)]
pub enum Plan {
    /// OSC press: the address with 1, then with 0.
    Press(String),
    /// OSC value on an address (the grand master, 0.0 to 1.0).
    Level(String, f32),
    /// Bytes for the MIDI output.
    Midi(Vec<u8>),
}

const SPB: &[&str] = &["spbPlay", "spbPauseBack", "spbSkipForward", "spbSkipBack", "spbNext", "spbPrev"];

pub fn plan(b: &VistaButton, ex: u32, device: u8) -> Result<Plan, String> {
    let ex = ex.max(1);
    Ok(match b.kind.as_str() {
        "go" => {
            let cue = number(&b.cue, "cue")?;
            let mut data = cue.into_bytes();
            if !b.list.trim().is_empty() {
                data.push(0x00);
                data.extend(number(&b.list, "cuelist")?.into_bytes());
            }
            Plan::Midi(msc(device, GO, &data))
        }
        // Go_Off with no cue number and the cuelist: releases the cuelist.
        "release" => {
            let mut data = vec![0x00];
            data.extend(number(&b.list, "cuelist")?.into_bytes());
            Plan::Midi(msc(device, GO_OFF, &data))
        }
        "fire" => {
            let n: u8 = b.cue.trim().parse().ok().filter(|n| *n <= 127).ok_or("The snapshot number should be 0 to 127")?;
            Plan::Midi(msc(device, FIRE, &[n]))
        }
        "release_all" => Plan::Midi(msc(device, RESET, &[])),
        "blackout" => Plan::Midi(msc(device, ALL_OFF, &[])),
        "restore" => Plan::Midi(msc(device, RESTORE, &[])),
        "playback" => Plan::Press(format!(
            "/V3/console/EX/{ex}/playbackButton/panel/{}/bank/{}/row/{}/col/{}",
            b.panel.min(1), b.bank.min(1), b.row.min(9), b.col.min(9)
        )),
        "grid" => Plan::Press(format!(
            "/V3/actionGrid/{}/button/row/{}/col/{}",
            b.grid.max(1), b.row.min(99), b.col.min(99)
        )),
        "spb" => {
            let which = SPB.iter().find(|s| **s == b.spb).ok_or("Pick a super playback button")?;
            Plan::Press(format!("/V3/console/EX/{ex}/{which}"))
        }
        "gm" => Plan::Level(format!("/V3/console/EX/{ex}/gmFader"), f32::from(b.level.min(100)) / 100.0),
        other => return Err(format!("Unknown Vista button kind \"{other}\"")),
    })
}

async fn osc(host: &str, port: u16, packets: Vec<OscPacket>) -> Result<(), String> {
    if host.trim().is_empty() {
        return Err("Type the Vista computer's address in Settings, Vista lighting desk".into());
    }
    let sock = tokio::net::UdpSocket::bind(("0.0.0.0", 0)).await.map_err(|e| e.to_string())?;
    let dest = format!("{}:{}", host.trim(), if port == 0 { 8000 } else { port });
    for (i, p) in packets.iter().enumerate() {
        if i > 0 {
            // A real button press: down, a beat, up.
            tokio::time::sleep(Duration::from_millis(120)).await;
        }
        let buf = encoder::encode(p).map_err(|e| e.to_string())?;
        sock.send_to(&buf, &dest).await.map_err(|e| format!("Couldn't reach Vista at {dest}: {e}"))?;
    }
    Ok(())
}

fn message(addr: &str, arg: OscType) -> OscPacket {
    OscPacket::Message(OscMessage { addr: addr.to_string(), args: vec![arg] })
}

pub async fn press(s: &Settings, index: usize) -> Result<(), String> {
    if !s.vista_enabled {
        return Err("Vista control is off in Settings".into());
    }
    let b = s.vista_buttons.get(index).ok_or("That Vista button isn't set up any more")?;
    match plan(b, s.vista_ex, s.vista_msc_device)? {
        Plan::Press(addr) => {
            osc(&s.vista_host, s.vista_port, vec![message(&addr, OscType::Int(1)), message(&addr, OscType::Int(0))]).await
        }
        Plan::Level(addr, v) => osc(&s.vista_host, s.vista_port, vec![message(&addr, OscType::Float(v))]).await,
        Plan::Midi(bytes) => {
            let port = s.vista_midi_out.trim();
            if port.is_empty() {
                return Err("Pick the MIDI output that reaches Vista in Settings, Vista lighting desk".into());
            }
            // midir connections stay on this thread; opened fresh per press
            // (see midi::MidiOutState on network MIDI endpoints changing).
            let mut conn = crate::midi::open_out(port)?;
            conn.send(&bytes).map_err(|e| e.to_string())
        }
    }
}

#[tauri::command]
pub async fn vista_press(index: usize, app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    let s = app.state::<crate::settings::SettingsState>().lock().unwrap_or_else(|p| p.into_inner()).clone();
    press(&s, index).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn b(kind: &str) -> VistaButton {
        VistaButton { kind: kind.into(), ..Default::default() }
    }

    #[test]
    fn go_to_a_cue_in_a_cuelist() {
        let mut x = b("go");
        x.cue = "2.5".into();
        x.list = "3".into();
        assert_eq!(
            plan(&x, 1, 1).unwrap(),
            Plan::Midi(vec![0xF0, 0x7F, 0x01, 0x02, 0x01, 0x01, b'2', b'.', b'5', 0x00, b'3', 0xF7])
        );
        x.list = String::new();
        assert_eq!(plan(&x, 1, 0x7F).unwrap(), Plan::Midi(vec![0xF0, 0x7F, 0x7F, 0x02, 0x01, 0x01, b'2', b'.', b'5', 0xF7]));
        x.cue = "1..2".into();
        assert!(plan(&x, 1, 1).is_err());
        x.cue = String::new();
        assert!(plan(&x, 1, 1).is_err());
    }

    #[test]
    fn release_fire_and_the_whole_rig() {
        let mut r = b("release");
        r.list = "4".into();
        assert_eq!(plan(&r, 1, 1).unwrap(), Plan::Midi(vec![0xF0, 0x7F, 0x01, 0x02, 0x01, 0x0B, 0x00, b'4', 0xF7]));
        let mut f = b("fire");
        f.cue = "12".into();
        assert_eq!(plan(&f, 1, 1).unwrap(), Plan::Midi(vec![0xF0, 0x7F, 0x01, 0x02, 0x01, 0x07, 12, 0xF7]));
        f.cue = "200".into();
        assert!(plan(&f, 1, 1).is_err());
        assert_eq!(plan(&b("blackout"), 1, 1).unwrap(), Plan::Midi(vec![0xF0, 0x7F, 0x01, 0x02, 0x01, 0x08, 0xF7]));
        assert_eq!(plan(&b("restore"), 1, 1).unwrap(), Plan::Midi(vec![0xF0, 0x7F, 0x01, 0x02, 0x01, 0x09, 0xF7]));
        assert_eq!(plan(&b("release_all"), 1, 1).unwrap(), Plan::Midi(vec![0xF0, 0x7F, 0x01, 0x02, 0x01, 0x0A, 0xF7]));
    }

    #[test]
    fn osc_addresses_match_vista_r5() {
        let mut p = b("playback");
        p.bank = 1;
        p.row = 2;
        p.col = 4;
        assert_eq!(plan(&p, 1, 1).unwrap(), Plan::Press("/V3/console/EX/1/playbackButton/panel/0/bank/1/row/2/col/4".into()));
        let mut g = b("grid");
        g.grid = 1;
        g.row = 1;
        g.col = 2;
        assert_eq!(plan(&g, 1, 1).unwrap(), Plan::Press("/V3/actionGrid/1/button/row/1/col/2".into()));
        let mut s = b("spb");
        s.spb = "spbPlay".into();
        assert_eq!(plan(&s, 2, 1).unwrap(), Plan::Press("/V3/console/EX/2/spbPlay".into()));
        s.spb = "save".into();
        assert!(plan(&s, 1, 1).is_err());
        let mut gm = b("gm");
        gm.level = 50;
        assert_eq!(plan(&gm, 0, 1).unwrap(), Plan::Level("/V3/console/EX/1/gmFader".into(), 0.5));
        assert!(plan(&b("nope"), 1, 1).is_err());
    }
}
