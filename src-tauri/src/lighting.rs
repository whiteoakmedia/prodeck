//! ProDeck Lighting: the DMX engine at the booth.
//!
//! The screens (src/pages/Lighting, src/lib/lighting) know fixtures, colours
//! and cues; they hand this engine plain channel values. The engine mixes
//! them every frame, about 40 times a second, on its own thread, so lights
//! stay smooth whatever the screen is doing (ProPresenter in front, the app
//! hidden), and sends the result to an Enttec DMX USB Pro.
//!
//! Mixing, per channel:
//!   * start from the patch's default (pan centred, shutter open, else 0);
//!   * playbacks: intensity channels take the highest of each look times its
//!     fader (HTP); every other channel takes the look of the fader raised
//!     most recently (LTP);
//!   * the programmer wins over playbacks for every channel it holds;
//!   * intensity channels are then scaled by the grand master, and blackout
//!     takes them to zero.
//! "Intensity channels" are dimmers, plus the colour channels of fixtures
//! with no dimmer (RGB pars), which the screens mark as such in the patch.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub const UNIVERSE: usize = 512;
/// Frames a second. DMX tops out near 44; 40 leaves the box headroom.
const FPS: u64 = 40;

#[derive(Clone, Default)]
struct Playback {
    level: f32,
    values: HashMap<u16, u8>,
    /// When its fader last went up from zero: the newest wins LTP channels.
    raised: u64,
}

/// The look on stage: a crossfade from what was showing to the new look.
#[derive(Clone, Default)]
struct Scene {
    from: HashMap<u16, u8>,
    to: HashMap<u16, u8>,
    started: Option<Instant>,
    secs: f32,
}

pub struct Engine {
    defaults: [u8; UNIVERSE],
    intensity: [bool; UNIVERSE],
    /// Wheels, gobos, macros: jump to the new value when a fade starts
    /// instead of sweeping through every slot on the way.
    snap: [bool; UNIVERSE],
    /// Area sliders: how much of each intensity channel gets through (0 to 1).
    scale: [f32; UNIVERSE],
    scene: Scene,
    programmer: HashMap<u16, u8>,
    playbacks: HashMap<String, Playback>,
    grand_master: f32,
    blackout: bool,
    seq: u64,
    frame: [u8; UNIVERSE],
    status: OutStatus,
}

#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct OutStatus {
    pub connected: bool,
    pub port: Option<String>,
    pub error: Option<String>,
    pub frames_sent: u64,
}

impl Default for Engine {
    fn default() -> Self {
        Engine {
            defaults: [0; UNIVERSE],
            intensity: [false; UNIVERSE],
            snap: [false; UNIVERSE],
            scale: [1.0; UNIVERSE],
            scene: Scene::default(),
            programmer: HashMap::new(),
            playbacks: HashMap::new(),
            grand_master: 1.0,
            blackout: false,
            seq: 0,
            frame: [0; UNIVERSE],
            status: OutStatus::default(),
        }
    }
}

impl Engine {
    /// The universe as it should be right now. Pure: tested without a box.
    /// The scene's value for each channel it touches, `t` (0 to 1) into its fade.
    fn scene_values(&self, now: Instant) -> HashMap<u16, u8> {
        let sc = &self.scene;
        let t = match sc.started {
            Some(at) if sc.secs > 0.0 => (now.duration_since(at).as_secs_f32() / sc.secs).clamp(0.0, 1.0),
            _ => 1.0,
        };
        let mut out = HashMap::new();
        for (&ch, &v) in sc.to.iter() {
            let i = ch as usize;
            if i == 0 || i > UNIVERSE {
                continue;
            }
            let base = |c: u16| sc.from.get(&c).copied().unwrap_or(if self.intensity[i - 1] { 0 } else { self.defaults[i - 1] });
            let a = base(ch) as f32;
            let x = if self.snap[i - 1] { v as f32 } else { a + (v as f32 - a) * t };
            out.insert(ch, x.round().clamp(0.0, 255.0) as u8);
        }
        // Channels the old look set and the new one doesn't fade back out.
        for (&ch, &v) in sc.from.iter() {
            let i = ch as usize;
            if out.contains_key(&ch) || i == 0 || i > UNIVERSE {
                continue;
            }
            let rest = if self.intensity[i - 1] { 0.0 } else { self.defaults[i - 1] as f32 };
            let x = if self.snap[i - 1] { rest } else { v as f32 + (rest - v as f32) * t };
            out.insert(ch, x.round().clamp(0.0, 255.0) as u8);
        }
        out
    }

    pub fn compose(&self) -> [u8; UNIVERSE] {
        self.compose_at(Instant::now())
    }

    pub fn compose_at(&self, now: Instant) -> [u8; UNIVERSE] {
        let mut out = self.defaults;
        let scene = self.scene_values(now);
        for (&ch, &v) in &scene {
            out[ch as usize - 1] = v;
        }
        let mut ltp_owner: [u64; UNIVERSE] = [0; UNIVERSE];
        let mut htp: [f32; UNIVERSE] = [0.0; UNIVERSE];
        let mut htp_set = [false; UNIVERSE];
        for (&ch, &v) in &scene {
            let i = ch as usize - 1;
            if self.intensity[i] {
                htp[i] = v as f32;
                htp_set[i] = true;
            }
        }
        for pb in self.playbacks.values() {
            if pb.level <= 0.0 {
                continue;
            }
            for (&ch, &v) in &pb.values {
                let i = ch as usize;
                if i == 0 || i > UNIVERSE {
                    continue;
                }
                let i = i - 1;
                if self.intensity[i] {
                    let x = v as f32 * pb.level.min(1.0);
                    if !htp_set[i] || x > htp[i] {
                        htp[i] = x;
                        htp_set[i] = true;
                    }
                } else if pb.raised >= ltp_owner[i] {
                    ltp_owner[i] = pb.raised;
                    out[i] = v;
                }
            }
        }
        for i in 0..UNIVERSE {
            if htp_set[i] {
                out[i] = htp[i].round().clamp(0.0, 255.0) as u8;
            }
        }
        for (&ch, &v) in &self.programmer {
            let i = ch as usize;
            if i >= 1 && i <= UNIVERSE {
                out[i - 1] = v;
            }
        }
        let gm = if self.blackout { 0.0 } else { self.grand_master.clamp(0.0, 1.0) };
        for i in 0..UNIVERSE {
            if self.intensity[i] {
                let k = gm * self.scale[i].clamp(0.0, 1.0);
                if k < 1.0 {
                    out[i] = (out[i] as f32 * k).round() as u8;
                }
            }
        }
        out
    }
}

pub type LightingState = Arc<Mutex<Engine>>;

pub fn new_state() -> LightingState {
    Arc::new(Mutex::new(Engine::default()))
}

// ------------------------------------------------------------------ Enttec

/// An Enttec DMX USB Pro "Output Only Send DMX" message (label 6): start
/// code 0 then the 512 channels, framed 0x7E .. 0xE7.
pub fn enttec_packet(frame: &[u8; UNIVERSE]) -> Vec<u8> {
    let len = UNIVERSE + 1;
    let mut p = Vec::with_capacity(len + 5);
    p.push(0x7E);
    p.push(6);
    p.push((len & 0xFF) as u8);
    p.push((len >> 8) as u8);
    p.push(0); // DMX start code
    p.extend_from_slice(frame);
    p.push(0xE7);
    p
}

/// The serial ports that look like an Enttec DMX USB Pro (FTDI, serial EN...
/// or "DMX USB PRO"), best match first.
pub fn find_enttec() -> Vec<String> {
    let Ok(ports) = serialport::available_ports() else { return vec![] };
    let mut found: Vec<(u8, String)> = vec![];
    for p in ports {
        if let serialport::SerialPortType::UsbPort(u) = &p.port_type {
            let product = u.product.clone().unwrap_or_default().to_lowercase();
            let serial = u.serial_number.clone().unwrap_or_default().to_uppercase();
            let ftdi = u.vid == 0x0403 && u.pid == 0x6001;
            let score = if product.contains("dmx usb pro") || serial.starts_with("EN") {
                2
            } else if ftdi {
                1
            } else {
                0
            };
            // macOS lists each device twice (tty and cu); cu is the one to write.
            if score > 0 && !p.port_name.contains("/tty.") {
                found.push((score, p.port_name.clone()));
            }
        }
    }
    found.sort_by(|a, b| b.0.cmp(&a.0));
    found.into_iter().map(|f| f.1).collect()
}

/// Start the output thread once, at launch. It mixes and sends every frame,
/// and finds (or re-finds) the box on its own.
pub fn start(state: LightingState) {
    std::thread::Builder::new()
        .name("prodeck-dmx".into())
        .spawn(move || run(state))
        .ok();
}

fn run(state: LightingState) {
    let tick = Duration::from_millis(1000 / FPS);
    let mut port: Option<Box<dyn serialport::SerialPort>> = None;
    let mut last_try = Instant::now() - Duration::from_secs(10);
    loop {
        let started = Instant::now();
        let frame = {
            let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
            let f = e.compose();
            e.frame = f;
            f
        };
        if port.is_none() && last_try.elapsed() >= Duration::from_secs(2) {
            last_try = Instant::now();
            let mut err = None;
            for name in find_enttec() {
                match serialport::new(&name, 57_600).timeout(Duration::from_millis(200)).open() {
                    Ok(p) => {
                        port = Some(p);
                        set_status(&state, true, Some(name), None);
                        err = None;
                        break;
                    }
                    Err(e) => {
                        let busy = matches!(e.kind(), serialport::ErrorKind::NoDevice)
                            || e.to_string().to_lowercase().contains("busy")
                            || e.to_string().to_lowercase().contains("in use");
                        err = Some(if busy {
                            "Another app is using the DMX box. Quit other lighting apps (Lightkey, QLC+) and ProDeck takes it over by itself.".into()
                        } else {
                            format!("The DMX box wouldn't open: {e}")
                        });
                    }
                }
            }
            if port.is_none() {
                set_status(&state, false, None, err.or(Some("No Enttec DMX USB Pro plugged in".into())));
            }
        }
        if let Some(p) = port.as_mut() {
            if let Err(e) = p.write_all(&enttec_packet(&frame)) {
                port = None;
                set_status(&state, false, None, Some(format!("The DMX box stopped answering: {e}")));
            } else {
                let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
                e.status.frames_sent += 1;
            }
        }
        let spent = started.elapsed();
        if spent < tick {
            std::thread::sleep(tick - spent);
        }
    }
}

fn set_status(state: &LightingState, connected: bool, port: Option<String>, error: Option<String>) {
    let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
    e.status.connected = connected;
    if port.is_some() || !connected {
        e.status.port = port;
    }
    e.status.error = error;
}

// ---------------------------------------------------------------- commands

/// Channel values from the screens: [[channel 1 to 512, value 0 to 255], ...].
type Values = Vec<(u16, u8)>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchInfo {
    /// 512 defaults.
    pub defaults: Vec<u8>,
    /// Channel numbers (1 to 512) that are intensity.
    pub intensity: Vec<u16>,
    /// Channel numbers that jump rather than fade (wheels, gobos, macros).
    #[serde(default)]
    pub snap: Vec<u16>,
}

pub fn apply_patch(e: &mut Engine, p: &PatchInfo) {
    e.defaults = [0; UNIVERSE];
    for (i, v) in p.defaults.iter().take(UNIVERSE).enumerate() {
        e.defaults[i] = *v;
    }
    e.intensity = [false; UNIVERSE];
    for &ch in &p.intensity {
        if ch >= 1 && (ch as usize) <= UNIVERSE {
            e.intensity[ch as usize - 1] = true;
        }
    }
    e.snap = [false; UNIVERSE];
    for &ch in &p.snap {
        if ch >= 1 && (ch as usize) <= UNIVERSE {
            e.snap[ch as usize - 1] = true;
        }
    }
}

/// Fade the stage to a new look over `secs`, starting from exactly what the
/// scene shows now, so a GO mid-fade carries on smoothly.
pub fn apply_scene(e: &mut Engine, values: Values, secs: f32, now: Instant) {
    let current = e.scene_values(now);
    e.scene = Scene { from: current, to: values.into_iter().collect(), started: Some(now), secs: secs.max(0.0) };
}

pub fn apply_playback(e: &mut Engine, id: &str, level: f32, values: Option<Values>) {
    e.seq += 1;
    let seq = e.seq;
    let pb = e.playbacks.entry(id.to_string()).or_default();
    if pb.level <= 0.0 && level > 0.0 {
        pb.raised = seq;
    }
    pb.level = level.clamp(0.0, 1.0);
    if let Some(v) = values {
        pb.values = v.into_iter().collect();
    }
}

#[tauri::command]
pub fn lighting_set_patch(patch: PatchInfo, state: tauri::State<'_, LightingState>) {
    let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
    apply_patch(&mut e, &patch);
}

#[tauri::command]
pub fn lighting_set_programmer(values: Values, state: tauri::State<'_, LightingState>) {
    let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
    e.programmer = values.into_iter().collect();
}

/// A look on a fader. `values` None just moves the fader.
#[tauri::command]
pub fn lighting_set_playback(id: String, level: f32, values: Option<Values>, state: tauri::State<'_, LightingState>) {
    let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
    apply_playback(&mut e, &id, level, values);
}

/// Fade the stage to a look: the main "tap a look" and GO.
#[tauri::command]
pub fn lighting_go(values: Values, fade_secs: f32, state: tauri::State<'_, LightingState>) {
    let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
    apply_scene(&mut e, values, fade_secs, Instant::now());
}

/// Area sliders: [channel, 0 to 1] for every intensity channel in an area.
/// Channels not listed go back to full.
#[tauri::command]
pub fn lighting_set_scale(scale: Vec<(u16, f32)>, state: tauri::State<'_, LightingState>) {
    let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
    e.scale = [1.0; UNIVERSE];
    for (ch, k) in scale {
        if ch >= 1 && (ch as usize) <= UNIVERSE {
            e.scale[ch as usize - 1] = k.clamp(0.0, 1.0);
        }
    }
}

#[tauri::command]
pub fn lighting_remove_playback(id: String, state: tauri::State<'_, LightingState>) {
    let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
    e.playbacks.remove(&id);
}

#[tauri::command]
pub fn lighting_set_master(grand_master: f32, blackout: bool, state: tauri::State<'_, LightingState>) {
    let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
    e.grand_master = grand_master.clamp(0.0, 1.0);
    e.blackout = blackout;
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LightingSnapshot {
    pub status: OutStatus,
    /// What is going out right now, channel 1 first.
    pub frame: Vec<u8>,
    pub grand_master: f32,
    pub blackout: bool,
}

#[tauri::command]
pub fn lighting_state(state: tauri::State<'_, LightingState>) -> LightingSnapshot {
    let e = state.lock().unwrap_or_else(|p| p.into_inner());
    LightingSnapshot {
        status: e.status.clone(),
        frame: e.frame.to_vec(),
        grand_master: e.grand_master,
        blackout: e.blackout,
    }
}

#[tauri::command]
pub fn lighting_ports() -> Vec<String> {
    find_enttec()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn engine() -> Engine {
        let mut e = Engine::default();
        // ch 1 dimmer, ch 2 to 4 RGB of a fixture without a dimmer, ch 5 pan.
        apply_patch(&mut e, &PatchInfo { defaults: { let mut d = vec![0u8; 512]; d[4] = 128; d }, intensity: vec![1, 2, 3, 4], snap: vec![] });
        e
    }

    #[test]
    fn defaults_go_out_with_nothing_running() {
        let e = engine();
        let f = e.compose();
        assert_eq!(f[0], 0);
        assert_eq!(f[4], 128, "pan sits at its default");
    }

    #[test]
    fn intensity_is_highest_takes_precedence_scaled_by_fader() {
        let mut e = engine();
        apply_playback(&mut e, "a", 0.5, Some(vec![(1, 200)]));
        apply_playback(&mut e, "b", 1.0, Some(vec![(1, 80)]));
        assert_eq!(e.compose()[0], 100, "50% of 200 beats 100% of 80");
        apply_playback(&mut e, "a", 0.0, None);
        assert_eq!(e.compose()[0], 80);
    }

    #[test]
    fn other_channels_follow_the_fader_raised_last() {
        let mut e = engine();
        apply_playback(&mut e, "a", 1.0, Some(vec![(5, 10)]));
        apply_playback(&mut e, "b", 1.0, Some(vec![(5, 250)]));
        assert_eq!(e.compose()[4], 250);
        apply_playback(&mut e, "a", 0.0, None);
        apply_playback(&mut e, "a", 0.6, None);
        assert_eq!(e.compose()[4], 10, "raising a again makes it newest");
    }

    #[test]
    fn programmer_wins_and_masters_scale_intensity_only() {
        let mut e = engine();
        apply_playback(&mut e, "a", 1.0, Some(vec![(1, 255), (5, 40)]));
        e.programmer = [(2u16, 200u8), (5, 90)].into_iter().collect();
        e.grand_master = 0.5;
        let f = e.compose();
        assert_eq!(f[0], 128, "dimmer at half");
        assert_eq!(f[1], 100, "dimmerless red scales too");
        assert_eq!(f[4], 90, "pan untouched by the grand master, programmer wins");
        e.blackout = true;
        let f = e.compose();
        assert_eq!((f[0], f[1], f[4]), (0, 0, 90));
    }

    #[test]
    fn a_look_fades_in_from_dark_and_snaps_wheels() {
        let mut e = engine();
        e.snap[5] = true; // ch 6 is a wheel
        let t0 = Instant::now();
        apply_scene(&mut e, vec![(1, 200), (5, 228), (6, 90)], 2.0, t0);
        let half = e.compose_at(t0 + Duration::from_secs(1));
        assert_eq!(half[0], 100, "dimmer halfway up");
        assert_eq!(half[4], 178, "pan halfway from its default 128");
        assert_eq!(half[5], 90, "the wheel jumped straight to its slot");
        let done = e.compose_at(t0 + Duration::from_secs(3));
        assert_eq!((done[0], done[4]), (200, 228));
    }

    #[test]
    fn a_new_look_fades_from_what_shows_now() {
        let mut e = engine();
        let t0 = Instant::now();
        apply_scene(&mut e, vec![(1, 200)], 0.0, t0);
        apply_scene(&mut e, vec![(2, 100)], 2.0, t0 + Duration::from_secs(1));
        let mid = e.compose_at(t0 + Duration::from_secs(2));
        assert_eq!(mid[0], 100, "the old dimmer fades out");
        assert_eq!(mid[1], 50, "the new colour fades in");
    }

    #[test]
    fn area_sliders_scale_only_their_intensity() {
        let mut e = engine();
        apply_scene(&mut e, vec![(1, 200), (5, 40)], 0.0, Instant::now());
        e.scale[0] = 0.5;
        e.scale[4] = 0.0; // pan isn't intensity: untouched
        let f = e.compose();
        assert_eq!((f[0], f[4]), (100, 40));
    }

    #[test]
    fn enttec_frame_is_label_6_with_start_code() {
        let mut f = [0u8; UNIVERSE];
        f[0] = 255;
        let p = enttec_packet(&f);
        assert_eq!(&p[..5], &[0x7E, 6, 0x01, 0x02, 0]);
        assert_eq!(p[5], 255);
        assert_eq!(*p.last().unwrap(), 0xE7);
        assert_eq!(p.len(), 512 + 6);
    }
}
