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

/// One DMX universe.
pub const DMX: usize = 512;
/// Universes ProDeck mixes. Channel numbers run through them end to end:
/// universe 2's channel 1 is 513.
pub const UNIVERSES: usize = 8;
/// Every channel the engine mixes (`UNIVERSES` universes, end to end).
pub const UNIVERSE: usize = DMX * UNIVERSES;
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

/// What an effect does to its lights.
#[derive(Clone, Copy, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum EffectKind {
    /// Brightness breathes up and down.
    Pulse,
    /// Each light in turn, one after another.
    Chase,
    /// Colour travels round the wheel.
    Rainbow,
    /// Moving lights swing side to side.
    Sweep,
    /// Moving lights trace a circle.
    Circle,
    /// Uneven, like candles or fire.
    Flicker,
    /// Flashes, never faster than STROBE_MAX_HZ.
    Strobe,
    /// A chase that runs across and back.
    Bounce,
    /// Random lights twinkle.
    Sparkle,
    /// Random bright flashes, never more than STROBE_MAX_HZ on a light.
    Lightning,
    /// Colour snaps round the wheel in six steps.
    ColourJump,
    /// Moving lights trace a figure eight.
    FigureEight,
    /// Moving lights tilt up and down.
    Nod,
}

/// Strobes never flash faster than this, whatever the speed asks for.
pub const STROBE_MAX_HZ: f32 = 3.0;

/// One light in an effect, by its channels (absolute, 1 to 512).
#[derive(Clone, Deserialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Member {
    /// Brightness: the dimmer, or a dimmerless fixture's colour channels.
    #[serde(default)]
    pub dim: Vec<u16>,
    /// Red, green, blue.
    #[serde(default)]
    pub rgb: Option<[u16; 3]>,
    /// Coarse and optional fine.
    #[serde(default)]
    pub pan: Option<(u16, Option<u16>)>,
    #[serde(default)]
    pub tilt: Option<(u16, Option<u16>)>,
}

#[derive(Clone, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EffectSpec {
    pub id: String,
    pub kind: EffectKind,
    /// Beats a minute.
    pub bpm: f32,
    /// Beats for one whole cycle.
    pub beats: f32,
    /// How strong, 0 to 1.
    pub size: f32,
    /// How far apart the lights are in the cycle, 0 (together) to 1 (spread
    /// over the whole cycle).
    pub spread: f32,
    pub members: Vec<Member>,
}

#[derive(Clone)]
struct Running {
    spec: EffectSpec,
    started: Instant,
}

pub struct Engine {
    defaults: [u8; UNIVERSE],
    intensity: [bool; UNIVERSE],
    /// Per channel: (glows from, full at, switch only), applied last.
    trim: [Option<(u8, u8, bool)>; UNIVERSE],
    /// Wheels, gobos, macros: jump to the new value when a fade starts
    /// instead of sweeping through every slot on the way.
    snap: [bool; UNIVERSE],
    /// Area sliders: how much of each intensity channel gets through (0 to 1).
    scale: [f32; UNIVERSE],
    scene: Scene,
    effects: Vec<Running>,
    programmer: HashMap<u16, u8>,
    playbacks: HashMap<String, Playback>,
    grand_master: f32,
    blackout: bool,
    seq: u64,
    frame: [u8; UNIVERSE],
    status: OutStatus,
    /// Set when ProDeck quits: the output thread sends one last frame and
    /// lets go of the box. The Enttec repeats whatever it was sent last for
    /// as long as it has power, so without this the rig stays frozen.
    release: bool,
    released: bool,
    /// How many universes the patch uses: the screens only need those.
    universes: usize,
    /// Build's Live mode: only the look being built goes out (the programmer
    /// and its effects, over the defaults), starting from black.
    solo: bool,
    /// Where the universe goes besides (or instead of) the USB box.
    usb_on: bool,
    net: Vec<crate::lighting_net::NetOutput>,
    /// What that last frame is: dark (every intensity at zero, positions
    /// held so moving lights don't swing) or the lights as they are.
    quit_dark: bool,
}

#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct OutStatus {
    pub connected: bool,
    pub port: Option<String>,
    pub error: Option<String>,
    pub frames_sent: u64,
    /// Whether ProDeck uses the USB box at all.
    pub usb_on: bool,
    /// Each network output (Art-Net, sACN).
    pub net: Vec<crate::lighting_net::NetState>,
}

impl Default for Engine {
    fn default() -> Self {
        Engine {
            defaults: [0; UNIVERSE],
            intensity: [false; UNIVERSE],
            trim: [None; UNIVERSE],
            snap: [false; UNIVERSE],
            scale: [1.0; UNIVERSE],
            scene: Scene::default(),
            effects: Vec::new(),
            programmer: HashMap::new(),
            playbacks: HashMap::new(),
            grand_master: 1.0,
            blackout: false,
            seq: 0,
            frame: [0; UNIVERSE],
            // Off until the app says this church has a rig: a church that
            // never set up Lighting may run another lighting app on the same
            // DMX box, and ProDeck must never take it from them.
            status: OutStatus { usb_on: false, ..OutStatus::default() },
            release: false,
            released: false,
            universes: 1,
            solo: false,
            usb_on: false,
            net: Vec::new(),
            quit_dark: true,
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
        let scene = if self.solo { HashMap::new() } else { self.scene_values(now) };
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
        for (id, pb) in &self.playbacks {
            // Solo keeps only the hazer running.
            if pb.level <= 0.0 || (self.solo && id != "haze") {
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
        for r in &self.effects {
            if self.solo && !r.spec.id.starts_with("edit:") {
                continue;
            }
            apply_effect(&mut out, &r.spec, now.duration_since(r.started).as_secs_f32());
        }
        let gm = if self.blackout { 0.0 } else { self.grand_master.clamp(0.0, 1.0) };
        for i in 0..UNIVERSE {
            if self.intensity[i] {
                let k = gm * self.scale[i].clamp(0.0, 1.0);
                if k < 1.0 {
                    out[i] = (out[i] as f32 * k).round() as u8;
                }
            }
            if let Some((from, to, switch)) = self.trim[i] {
                out[i] = trimmed(out[i], from, to, switch);
            }
        }
        out
    }
}

/// A repeatable 0..1 noise for flicker, from the light and the moment.
fn noise(i: usize, step: u64) -> f32 {
    let mut x = (i as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ step.wrapping_mul(0xC2B2_AE3D_27D4_EB4F);
    x ^= x >> 33;
    x = x.wrapping_mul(0xFF51_AFD7_ED55_8CCD);
    x ^= x >> 33;
    (x % 10_000) as f32 / 10_000.0
}

fn hue_rgb(h: f32) -> [f32; 3] {
    let h = (h.rem_euclid(1.0)) * 6.0;
    let x = 1.0 - ((h % 2.0) - 1.0).abs();
    match h as u32 {
        0 => [1.0, x, 0.0],
        1 => [x, 1.0, 0.0],
        2 => [0.0, 1.0, x],
        3 => [0.0, x, 1.0],
        4 => [x, 0.0, 1.0],
        _ => [1.0, 0.0, x],
    }
}

fn get16(out: &[u8; UNIVERSE], ch: (u16, Option<u16>)) -> f32 {
    let c = out[ch.0 as usize - 1] as f32 * 256.0;
    let f = ch.1.map(|x| out[x as usize - 1] as f32).unwrap_or(0.0);
    (c + f) / 65535.0
}

fn set16(out: &mut [u8; UNIVERSE], ch: (u16, Option<u16>), v: f32) {
    let x = (v.clamp(0.0, 1.0) * 65535.0).round() as u32;
    out[ch.0 as usize - 1] = (x >> 8) as u8;
    if let Some(f) = ch.1 {
        out[f as usize - 1] = (x & 0xFF) as u8;
    }
}

fn valid(ch: u16) -> bool {
    ch >= 1 && (ch as usize) <= UNIVERSE
}

/// Change `out` by one effect, `t` seconds after it started. It works on top
/// of the look: a pulse dims what the look lit, a sweep swings around where
/// the look points.
fn cycle_secs(e: &EffectSpec) -> f32 {
    (60.0 / e.bpm.max(1.0)) * e.beats.max(0.25)
}

pub fn apply_effect(out: &mut [u8; UNIVERSE], e: &EffectSpec, t: f32) {
    let n = e.members.len().max(1) as f32;
    let base = t / cycle_secs(e);
    let size = e.size.clamp(0.0, 1.0);
    for (i, m) in e.members.iter().enumerate() {
        let phase = (base + (i as f32 / n) * e.spread.clamp(0.0, 1.0)).rem_euclid(1.0);
        let dim_by = |out: &mut [u8; UNIVERSE], k: f32| {
            for &ch in &m.dim {
                if valid(ch) {
                    let v = out[ch as usize - 1] as f32 * k.clamp(0.0, 1.0);
                    out[ch as usize - 1] = v.round() as u8;
                }
            }
        };
        match e.kind {
            EffectKind::Pulse => dim_by(out, 1.0 - size * (0.5 + 0.5 * (std::f32::consts::TAU * phase).cos())),
            EffectKind::Chase => {
                // On for a slice of the cycle as wide as one light's share.
                let width = (1.0 / n).max(0.12);
                dim_by(out, if phase < width { 1.0 } else { 1.0 - size });
            }
            EffectKind::Flicker => {
                let step = (t * 12.0) as u64;
                dim_by(out, 1.0 - size * noise(i, step) * 0.85);
            }
            EffectKind::Strobe => {
                // Never faster than the cap: slow the cycle down if needed.
                let hz = (1.0 / cycle_secs(e)).min(STROBE_MAX_HZ);
                let p = (t * hz + (i as f32 / n) * e.spread).rem_euclid(1.0);
                dim_by(out, if p < 0.2 { 1.0 } else { 1.0 - size });
            }
            EffectKind::Rainbow => {
                if let Some([r, g, b]) = m.rgb {
                    if valid(r) && valid(g) && valid(b) {
                        let peak = out[r as usize - 1].max(out[g as usize - 1]).max(out[b as usize - 1]) as f32;
                        let peak = if peak > 0.0 { peak } else { 255.0 * size };
                        let c = hue_rgb(phase);
                        for (k, ch) in [r, g, b].into_iter().enumerate() {
                            out[ch as usize - 1] = (c[k] * peak).round() as u8;
                        }
                    }
                }
            }
            EffectKind::Bounce => {
                // The lit spot runs 0 to n-1 and back once a cycle.
                let tri = 1.0 - (2.0 * base.rem_euclid(1.0) - 1.0).abs();
                let at = tri * (n - 1.0);
                dim_by(out, if (i as f32 - at).abs() < 0.6 { 1.0 } else { 1.0 - size });
            }
            EffectKind::Sparkle => {
                // Eight chances a cycle; about one light in four is lit.
                let step = (base * 8.0).max(0.0) as u64;
                dim_by(out, if noise(i * 31 + 7, step) > 0.75 { 1.0 } else { 1.0 - size });
            }
            EffectKind::Lightning => {
                // At most STROBE_MAX_HZ chances a second, flashing for the
                // first part of the chance.
                let x = t * STROBE_MAX_HZ;
                let step = x.max(0.0) as u64;
                let flash = noise(i * 17 + 3, step) > 0.82 && x.fract() < 0.35;
                dim_by(out, if flash { 1.0 } else { 1.0 - size });
            }
            EffectKind::ColourJump => {
                if let Some([r, g, b]) = m.rgb {
                    if valid(r) && valid(g) && valid(b) {
                        let peak = out[r as usize - 1].max(out[g as usize - 1]).max(out[b as usize - 1]) as f32;
                        let peak = if peak > 0.0 { peak } else { 255.0 * size };
                        let c = hue_rgb((phase * 6.0).floor() / 6.0);
                        for (k, ch) in [r, g, b].into_iter().enumerate() {
                            out[ch as usize - 1] = (c[k] * peak).round() as u8;
                        }
                    }
                }
            }
            EffectKind::FigureEight | EffectKind::Nod => {
                let a = std::f32::consts::TAU * phase;
                if e.kind == EffectKind::FigureEight {
                    if let Some(pan) = m.pan.filter(|p| valid(p.0) && p.1.map(valid).unwrap_or(true)) {
                        let centre = get16(out, pan);
                        set16(out, pan, centre + size * 0.2 * a.sin());
                    }
                }
                if let Some(tilt) = m.tilt.filter(|p| valid(p.0) && p.1.map(valid).unwrap_or(true)) {
                    let centre = get16(out, tilt);
                    let swing = if e.kind == EffectKind::FigureEight { (2.0 * a).sin() * 0.1 } else { a.sin() * 0.15 };
                    set16(out, tilt, centre + size * swing);
                }
            }
            EffectKind::Sweep | EffectKind::Circle => {
                let a = std::f32::consts::TAU * phase;
                if let Some(pan) = m.pan.filter(|p| valid(p.0) && p.1.map(valid).unwrap_or(true)) {
                    let centre = get16(out, pan);
                    set16(out, pan, centre + size * 0.25 * a.sin());
                }
                if e.kind == EffectKind::Circle {
                    if let Some(tilt) = m.tilt.filter(|p| valid(p.0) && p.1.map(valid).unwrap_or(true)) {
                        let centre = get16(out, tilt);
                        set16(out, tilt, centre + size * 0.15 * a.cos());
                    }
                }
            }
        }
    }
}

pub type LightingState = Arc<Mutex<Engine>>;

pub fn new_state() -> LightingState {
    Arc::new(Mutex::new(Engine::default()))
}

// ------------------------------------------------------------------ Enttec

/// An Enttec DMX USB Pro "Output Only Send DMX" message (label 6): start
/// code 0 then the 512 channels, framed 0x7E .. 0xE7.
pub fn enttec_packet(frame: &[u8]) -> Vec<u8> {
    let frame = &frame[..DMX.min(frame.len())];
    let len = DMX + 1;
    let mut p = Vec::with_capacity(len + 5);
    p.push(0x7E);
    p.push(6);
    p.push((len & 0xFF) as u8);
    p.push((len >> 8) as u8);
    p.push(0); // DMX start code
    p.extend_from_slice(frame);
    p.resize(4 + len, 0);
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
    guard_exit_signals();
    std::thread::Builder::new()
        .name("prodeck-dmx".into())
        .spawn(move || run(state))
        .ok();
}

type Opened = Result<(String, Box<dyn serialport::SerialPort>), String>;

/// Open one port. On macOS, closing a USB serial port waits for everything
/// still queued to go out, and with no limit set it can wait for ever: the
/// app hangs while quitting and the port stays stuck until the box is
/// unplugged. So cap that wait at a second.
fn open_port(name: &str) -> Result<Box<dyn serialport::SerialPort>, serialport::Error> {
    let builder = serialport::new(name, 57_600).timeout(Duration::from_millis(200));
    #[cfg(target_os = "macos")]
    {
        use std::os::unix::io::AsRawFd;
        let p = builder.open_native()?;
        // TIOCSDRAINWAIT, _IOW('t', 87, int): seconds close() may wait to drain.
        const TIOCSDRAINWAIT: libc::c_ulong = 0x8004_7457;
        let secs: libc::c_int = 1;
        unsafe {
            libc::ioctl(p.as_raw_fd(), TIOCSDRAINWAIT, &secs);
        }
        DMX_FD.store(p.as_raw_fd(), std::sync::atomic::Ordering::Relaxed);
        return Ok(Box::new(p));
    }
    #[cfg(not(target_os = "macos"))]
    builder.open()
}

/// The box's file descriptor while it's open, so a signal handler can
/// throw away what's queued before the process closes it on the way out.
static DMX_FD: std::sync::atomic::AtomicI32 = std::sync::atomic::AtomicI32::new(-1);

/// Bytes still waiting to go out to the box, where the system can say.
fn queued_bytes() -> Option<i32> {
    #[cfg(target_os = "macos")]
    {
        let fd = DMX_FD.load(std::sync::atomic::Ordering::Relaxed);
        if fd < 0 {
            return None;
        }
        // TIOCOUTQ, _IOR('t', 115, int)
        const TIOCOUTQ: libc::c_ulong = 0x4004_7473;
        let mut n: libc::c_int = 0;
        if unsafe { libc::ioctl(fd, TIOCOUTQ, &mut n) } == 0 {
            return Some(n);
        }
    }
    None
}

/// Throw away anything still queued for the box. Safe from a signal handler.
pub fn flush_port() {
    let fd = DMX_FD.load(std::sync::atomic::Ordering::Relaxed);
    if fd >= 0 {
        #[cfg(unix)]
        unsafe {
            libc::tcflush(fd, libc::TCOFLUSH);
        }
    }
}

#[cfg(unix)]
extern "C" fn on_fatal_signal(sig: libc::c_int) {
    flush_port();
    unsafe {
        libc::signal(sig, libc::SIG_DFL);
        libc::raise(sig);
    }
}

/// Stopped by the system (restart, logout, `kill`) or crashing: the process
/// closes the box on its way out, and a close with frames still queued can
/// hang for good. Throw them away first.
fn guard_exit_signals() {
    #[cfg(unix)]
    unsafe {
        for sig in [libc::SIGTERM, libc::SIGINT, libc::SIGHUP, libc::SIGABRT, libc::SIGSEGV, libc::SIGBUS] {
            libc::signal(sig, on_fatal_signal as extern "C" fn(libc::c_int) as libc::sighandler_t);
        }
    }
}

/// The DMX USB Pro repeats the last frame it was sent for as long as it has
/// power, even after the port closes, so another desk or app on the same
/// line stays shut out. "Receive DMX on change" (label 8) turns its one DMX
/// port round to input, so it stops driving the line. The next frame ProDeck
/// sends (label 6) turns it back to output. Verified on the booth's box
/// 2026-12-03: the lights went straight back to the other controller.
pub fn listen_packet() -> [u8; 6] {
    [0x7E, 8, 1, 0, 1, 0xE7]
}

/// Stop the box driving the DMX line, before letting go of it.
fn stop_sending(p: &mut Box<dyn serialport::SerialPort>) {
    let _ = p.write_all(&listen_packet());
    std::thread::sleep(Duration::from_millis(40));
}

/// Let go of the box without ever blocking the output thread: throw away
/// whatever is still queued, then close it on a thread of its own.
fn let_go(p: Box<dyn serialport::SerialPort>) {
    DMX_FD.store(-1, std::sync::atomic::Ordering::Relaxed);
    let _ = p.clear(serialport::ClearBuffer::Output);
    std::thread::Builder::new().name("prodeck-dmx-close".into()).spawn(move || drop(p)).ok();
}

/// Find and open the box: the first Enttec that opens, or why none did.
fn open_box() -> Opened {
    let mut err = None;
    for name in find_enttec() {
        match open_port(&name) {
            Ok(p) => return Ok((name, p)),
            Err(e) => {
                let busy = matches!(e.kind(), serialport::ErrorKind::NoDevice)
                    || e.to_string().to_lowercase().contains("busy")
                    || e.to_string().to_lowercase().contains("in use");
                err = Some(if busy {
                    "Another app is using the DMX box. Quit other lighting apps (Lightkey, QLC+) and ProDeck takes it over by itself.".to_string()
                } else {
                    format!("The DMX box wouldn't open: {e}")
                });
            }
        }
    }
    Err(err.unwrap_or_else(|| "No Enttec DMX USB Pro plugged in".into()))
}

fn run(state: LightingState) {
    let tick = Duration::from_millis(1000 / FPS);
    let mut port: Option<Box<dyn serialport::SerialPort>> = None;
    let mut last_try = Instant::now() - Duration::from_secs(10);
    let mut opening: Option<std::sync::mpsc::Receiver<Opened>> = None;
    let mut opening_since = Instant::now();
    let mut last_write = Instant::now();
    let mut net = crate::lighting_net::NetSender::new();
    loop {
        let started = Instant::now();
        let (frame, releasing, usb_on, outs) = {
            let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
            if e.release && e.quit_dark {
                e.blackout = true;
            }
            let f = e.compose();
            e.frame = f;
            (f, e.release, e.usb_on, e.net.clone())
        };
        // The network outputs: on change, and a keep-alive each second.
        net.send(&outs, &frame[..], releasing, false);
        {
            let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
            e.status.net = net.states.clone();
            e.status.usb_on = usb_on;
        }
        if !usb_on {
            if let Some(mut p) = port.take() {
                stop_sending(&mut p);
                let_go(p);
            }
            if opening.is_none() {
                let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
                e.status.connected = false;
                e.status.port = None;
                e.status.error = Some("The USB box is turned off in Setup".into());
            }
        }
        if releasing {
            // Network receivers: the last frame twice more, then tell sACN
            // receivers this source has stopped.
            for _ in 0..2 {
                net.send(&outs, &frame[..], true, false);
                std::thread::sleep(Duration::from_millis(20));
            }
            net.send(&outs, &frame[..], true, true);
            // Say it a few times: the box only keeps the last one it heard.
            if let Some(mut p) = port.take() {
                for _ in 0..3 {
                    let _ = p.write_all(&enttec_packet(&frame));
                    std::thread::sleep(Duration::from_millis(30));
                }
                // Give the last frame a moment to go out, then stop the box
                // repeating it and close.
                std::thread::sleep(Duration::from_millis(60));
                stop_sending(&mut p);
                let_go(p);
            }
            let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
            e.released = true;
            e.status.connected = false;
            return;
        }
        // Open the box off this thread: a wedged USB serial driver can hang
        // open() for good, and the mix (and the screens) must keep going.
        if port.is_none() && usb_on {
            if let Some(rx) = opening.as_ref() {
                match rx.try_recv() {
                    Ok(Ok((name, p))) => {
                        port = Some(p);
                        set_status(&state, true, Some(name), None);
                        opening = None;
                    }
                    Ok(Err(msg)) => {
                        set_status(&state, false, None, Some(msg));
                        opening = None;
                        last_try = Instant::now();
                    }
                    Err(std::sync::mpsc::TryRecvError::Empty) => {
                        if opening_since.elapsed() > Duration::from_secs(3) {
                            set_status(&state, false, None, Some("The DMX box isn't answering. Unplug it from this computer and plug it back in.".into()));
                        }
                    }
                    Err(std::sync::mpsc::TryRecvError::Disconnected) => opening = None,
                }
            } else if last_try.elapsed() >= Duration::from_secs(2) {
                last_try = Instant::now();
                let (tx, rx) = std::sync::mpsc::channel();
                std::thread::Builder::new()
                    .name("prodeck-dmx-open".into())
                    .spawn(move || {
                        let _ = tx.send(open_box());
                    })
                    .ok();
                opening = Some(rx);
                opening_since = Instant::now();
            }
        }
        // Only send when the last frame has gone out. The box repeats the
        // last frame by itself, so skipping costs nothing, and nothing is left
        // queued for macOS to wait on if ProDeck ever stops without warning.
        let backed_up = queued_bytes().map(|n| n > 0).unwrap_or(false) && last_write.elapsed() < Duration::from_millis(500);
        if let Some(p) = port.as_mut().filter(|_| !backed_up) {
            last_write = Instant::now();
            if let Err(e) = p.write_all(&enttec_packet(&frame)) {
                if let Some(p) = port.take() {
                    let_go(p);
                }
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

/// ProDeck is quitting: send the last frame and close the box, waiting a
/// moment for the output thread to do it.
pub fn release(state: &LightingState) {
    state.lock().unwrap_or_else(|p| p.into_inner()).release = true;
    let until = Instant::now() + Duration::from_millis(600);
    while Instant::now() < until {
        if state.lock().unwrap_or_else(|p| p.into_inner()).released {
            return;
        }
        std::thread::sleep(Duration::from_millis(10));
    }
}

/// A Lightkey project found on this computer.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LightkeyFile {
    pub path: String,
    pub name: String,
    /// Seconds since 1970.
    pub modified: u64,
}

/// Lightkey projects in iCloud Drive and the usual folders, newest first.
/// Read here rather than through the page's file picker, which can hand the
/// page an empty file from iCloud Drive.
#[tauri::command]
pub fn lighting_lightkey_projects() -> Vec<LightkeyFile> {
    let Some(home) = dirs::home_dir() else { return vec![] };
    let roots = [
        home.join("Library/Mobile Documents/com~apple~CloudDocs"),
        home.join("Documents"),
        home.join("Desktop"),
        home.join("Downloads"),
    ];
    let mut out = vec![];
    for r in roots {
        find_lightkey(&r, 3, &mut out);
    }
    out.sort_by(|a, b| b.modified.cmp(&a.modified));
    out.dedup_by(|a, b| a.path == b.path);
    out.truncate(20);
    out
}

fn find_lightkey(dir: &std::path::Path, depth: u32, out: &mut Vec<LightkeyFile>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten().take(3000) {
        let p = e.path();
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        if name.to_lowercase().ends_with(".lightkeyproj") {
            let modified = e
                .metadata()
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            out.push(LightkeyFile { path: p.to_string_lossy().to_string(), name: name.trim_end_matches(".lightkeyproj").to_string(), modified });
        } else if depth > 0 && e.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            find_lightkey(&p, depth - 1, out);
        }
    }
}

/// The bytes of a Lightkey project (only .lightkeyproj files, 64 MB at most).
#[tauri::command]
pub fn lighting_read_lightkey(path: String) -> Result<tauri::ipc::Response, String> {
    if !path.to_lowercase().ends_with(".lightkeyproj") {
        return Err("Only Lightkey projects can be read here.".into());
    }
    let meta = std::fs::metadata(&path).map_err(|e| format!("That project couldn't be opened: {e}"))?;
    if meta.len() > 64 * 1024 * 1024 {
        return Err("That project is too big to read.".into());
    }
    let bytes = std::fs::read(&path).map_err(|e| format!("That project couldn't be read: {e}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

/// What the Lighting page last said is on stage, for Stream Deck feedback
/// (web.rs deck-state).
static DECK: std::sync::Mutex<Option<serde_json::Value>> = std::sync::Mutex::new(None);

pub fn deck_state() -> serde_json::Value {
    DECK.lock().unwrap_or_else(|p| p.into_inner()).clone().unwrap_or(serde_json::Value::Null)
}

#[tauri::command]
pub fn lighting_set_deck_state(state: serde_json::Value) {
    *DECK.lock().unwrap_or_else(|p| p.into_inner()) = Some(state);
}

/// Save the lighting setup to a file on the Desktop and show it in Finder.
#[tauri::command]
pub fn lighting_export(app: tauri::AppHandle, text: String) -> Result<String, String> {
    use tauri_plugin_opener::OpenerExt;
    let desk = dirs::desktop_dir().or_else(dirs::home_dir).ok_or("no home directory")?;
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let (y, m, d) = crate::backup::civil_from_days((secs / 86_400) as i64);
    let path = desk.join(format!("ProDeck-lighting-{y:04}{m:02}{d:02}.json"));
    std::fs::write(&path, text).map_err(|e| format!("Couldn't save it: {e}"))?;
    let _ = app.opener().reveal_item_in_dir(&path);
    Ok(path.display().to_string())
}

/// Automatic copies of the lighting setup, kept before big changes (redoing
/// songs, deleting looks, bringing looks in, a new colour theme) so any of
/// them can be put back. The newest 20 are kept.
fn copies_dir() -> std::path::PathBuf {
    crate::settings::data_dir().join("lighting-copies")
}

#[derive(serde::Serialize)]
pub struct LightingCopy {
    pub name: String,
    /// Seconds since 1970, from the file name.
    pub at: u64,
    pub label: String,
}

/// A copy's file name: the time, then what was about to change.
fn copy_name(at: u64, label: &str) -> String {
    let clean: String = label.chars().filter(|c| c.is_alphanumeric() || *c == ' ').take(60).collect();
    format!("{at}-{}.json", clean.trim().replace(' ', "_"))
}

fn read_copy_name(name: &str) -> Option<LightingCopy> {
    let stem = name.strip_suffix(".json")?;
    let (at, label) = stem.split_once('-')?;
    Some(LightingCopy { name: name.to_string(), at: at.parse().ok()?, label: label.replace('_', " ") })
}

#[tauri::command]
pub fn lighting_copy_save(label: String, text: String) -> Result<(), String> {
    let dir = copies_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    crate::settings::write_text_atomic(&dir.join(copy_name(at, &label)), &text)?;
    let mut all = lighting_copies();
    if all.len() > 20 {
        for c in all.drain(20..) {
            let _ = std::fs::remove_file(dir.join(c.name));
        }
    }
    Ok(())
}

/// The copies, newest first.
#[tauri::command]
pub fn lighting_copies() -> Vec<LightingCopy> {
    let Ok(rd) = std::fs::read_dir(copies_dir()) else { return vec![] };
    let mut out: Vec<LightingCopy> = rd.flatten().filter_map(|e| read_copy_name(&e.file_name().to_string_lossy())).collect();
    out.sort_by(|a, b| b.at.cmp(&a.at).then(b.name.cmp(&a.name)));
    out
}

#[tauri::command]
pub fn lighting_copy_read(name: String) -> Result<String, String> {
    if read_copy_name(&name).is_none() || name.contains('/') || name.contains("..") {
        return Err("That copy isn't one ProDeck kept.".into());
    }
    std::fs::read_to_string(copies_dir().join(name)).map_err(|e| format!("That copy couldn't be read: {e}"))
}

#[cfg(test)]
mod copy_tests {
    use super::*;
    #[test]
    fn copy_names_round_trip() {
        let n = copy_name(1_764_000_000, "Before deleting 3 looks!");
        assert_eq!(n, "1764000000-Before_deleting_3_looks.json");
        let c = read_copy_name(&n).unwrap();
        assert_eq!(c.at, 1_764_000_000);
        assert_eq!(c.label, "Before deleting 3 looks");
        assert!(read_copy_name("notes.txt").is_none());
        assert!(read_copy_name("abc-x.json").is_none());
    }
}

/// Build's Live mode: only the look being built goes out, from black.
#[tauri::command]
pub fn lighting_set_solo(on: bool, state: tauri::State<'_, LightingState>) {
    state.lock().unwrap_or_else(|p| p.into_inner()).solo = on;
}

/// Where the universe goes: the USB box (on or off) and network outputs.
#[tauri::command]
pub fn lighting_set_outputs(usb: bool, net: Vec<crate::lighting_net::NetOutput>, state: tauri::State<'_, LightingState>) {
    let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
    e.usb_on = usb;
    e.net = net;
}

/// What the lights do when ProDeck quits: go dark, or stay as they are.
#[tauri::command]
pub fn lighting_set_quit(dark: bool, state: tauri::State<'_, LightingState>) {
    state.lock().unwrap_or_else(|p| p.into_inner()).quit_dark = dark;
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
    /// Lamps that don't dim evenly: [channel, glows from, full at, switch
    /// only]. A lamp that stays dark below 30% has "glows from" 77.
    #[serde(default)]
    pub trims: Vec<(u16, u8, u8, bool)>,
}

pub fn apply_patch(e: &mut Engine, p: &PatchInfo) {
    e.defaults = [0; UNIVERSE];
    e.universes = p.defaults.len().div_ceil(DMX).clamp(1, UNIVERSES);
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
    e.trim = [None; UNIVERSE];
    for &(ch, from, to, switch) in &p.trims {
        if ch >= 1 && (ch as usize) <= UNIVERSE {
            e.trim[ch as usize - 1] = Some((from.min(to), to.max(from), switch));
        }
    }
}

/// A lamp's level through its trim: off stays off; anything above off
/// starts where the lamp first glows and reaches full where it's at full.
/// A switched circuit is on from half way, so a fade doesn't chatter it.
pub fn trimmed(v: u8, from: u8, to: u8, switch: bool) -> u8 {
    if v == 0 {
        return 0;
    }
    if switch {
        return if v >= 128 { 255 } else { 0 };
    }
    let span = to.saturating_sub(from) as u32;
    (from as u32 + (v as u32 * span + 127) / 255).min(255) as u8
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

/// Start or change effects. Effects whose id starts with `group` and isn't
/// listed stop, so a look swaps its whole set at once ("look:" for the look
/// on stage, "edit:" for Build's preview). Kept ones keep their timing.
pub fn apply_effects(e: &mut Engine, group: &str, specs: Vec<EffectSpec>, now: Instant) {
    let keep: std::collections::HashSet<String> = specs.iter().map(|s| s.id.clone()).collect();
    e.effects.retain(|r| !r.spec.id.starts_with(group) || keep.contains(&r.spec.id));
    for spec in specs {
        if let Some(r) = e.effects.iter_mut().find(|r| r.spec.id == spec.id) {
            // A new tempo carries on from the same point in the cycle. Timing
            // from the old start at the new speed jumped the phase on every
            // tempo change (the band's tempo is re-heard every few seconds),
            // so moving lights snapped instead of swinging.
            let old = cycle_secs(&r.spec);
            let new = cycle_secs(&spec);
            if (old - new).abs() > f32::EPSILON {
                let t = now.saturating_duration_since(r.started).as_secs_f32();
                r.started = now.checked_sub(std::time::Duration::from_secs_f32((t * new / old).max(0.0))).unwrap_or(r.started);
            }
            r.spec = spec;
        } else {
            e.effects.push(Running { spec, started: now });
        }
    }
}

#[tauri::command]
pub fn lighting_set_effects(group: String, effects: Vec<EffectSpec>, state: tauri::State<'_, LightingState>) {
    let mut e = state.lock().unwrap_or_else(|p| p.into_inner());
    apply_effects(&mut e, &group, effects, Instant::now());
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
        frame: e.frame[..DMX * e.universes.clamp(1, UNIVERSES)].to_vec(),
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

    #[test]
    fn leaves_the_dmx_box_alone_until_told() {
        // Another lighting app may own the box on a church that never set
        // up Lighting; the output thread only opens it once usb_on is set.
        let e = Engine::default();
        assert!(!e.usb_on);
        assert!(!e.status.usb_on);
    }

    fn engine() -> Engine {
        let mut e = Engine::default();
        // ch 1 dimmer, ch 2 to 4 RGB of a fixture without a dimmer, ch 5 pan.
        apply_patch(&mut e, &PatchInfo { defaults: { let mut d = vec![0u8; 512]; d[4] = 128; d }, intensity: vec![1, 2, 3, 4], snap: vec![], trims: vec![] });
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
    fn solo_shows_only_the_look_being_built() {
        let mut e = engine();
        apply_scene(&mut e, vec![(1, 255), (2, 255)], 0.0, Instant::now());
        apply_playback(&mut e, "haze", 1.0, Some(vec![(3, 100)]));
        apply_playback(&mut e, "sched:x", 1.0, Some(vec![(4, 200)]));
        e.programmer = [(2u16, 50u8)].into_iter().collect();
        e.solo = true;
        let f = e.compose();
        assert_eq!((f[0], f[1], f[2], f[3]), (0, 50, 100, 0), "scene and schedules gone, programmer and hazer stay");
        e.solo = false;
        assert_eq!(e.compose()[0], 255);
    }

    #[test]
    fn new_effects_stay_in_range_and_lightning_respects_the_cap() {
        let members = (0..6u16).map(|i| Member { dim: vec![i + 1], rgb: None, pan: None, tilt: None }).collect::<Vec<_>>();
        for kind in [EffectKind::Bounce, EffectKind::Sparkle, EffectKind::Lightning] {
            let spec = EffectSpec { id: "x".into(), kind, bpm: 120.0, beats: 4.0, size: 1.0, spread: 0.5, members: members.clone() };
            let mut lit_changes = 0;
            let mut prev = [0u8; 6];
            for k in 0..300 {
                let mut out = [255u8; UNIVERSE];
                apply_effect(&mut out, &spec, k as f32 / 30.0);
                let now: [u8; 6] = out[0..6].try_into().unwrap();
                if kind == EffectKind::Lightning {
                    for j in 0..6 {
                        if now[j] == 255 && prev[j] != 255 {
                            lit_changes += 1;
                        }
                    }
                }
                prev = now;
            }
            if kind == EffectKind::Lightning {
                // 10 seconds, 6 lights: never more than 3 flashes a second each.
                assert!(lit_changes <= 6 * 30, "{lit_changes} flashes");
            }
        }
    }

    #[test]
    fn trims_lift_lamps_that_stay_dark_and_switch_circuits_cleanly() {
        assert_eq!(trimmed(0, 77, 230, false), 0, "off stays off");
        assert_eq!(trimmed(1, 77, 230, false), 78, "just above off starts glowing");
        assert_eq!(trimmed(255, 77, 230, false), 230, "full is where it's full");
        assert_eq!(trimmed(100, 0, 255, true), 0);
        assert_eq!(trimmed(200, 0, 255, true), 255);
        let mut e = engine();
        apply_patch(&mut e, &PatchInfo { defaults: vec![0; 512], intensity: vec![1], snap: vec![], trims: vec![(1, 77, 255, false)] });
        e.programmer = [(1u16, 128u8)].into_iter().collect();
        e.grand_master = 1.0;
        assert_eq!(e.compose()[0], 166);
        e.blackout = true;
        assert_eq!(e.compose()[0], 0, "blackout is still black");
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

    fn spec(kind: EffectKind, members: Vec<Member>) -> EffectSpec {
        EffectSpec { id: "look:x".into(), kind, bpm: 60.0, beats: 4.0, size: 1.0, spread: 0.0, members }
    }

    #[test]
    fn pulse_breathes_from_dark_to_the_looks_level() {
        let mut out = [0u8; UNIVERSE];
        out[0] = 200;
        let e = spec(EffectKind::Pulse, vec![Member { dim: vec![1], ..Default::default() }]);
        let mut a = out;
        apply_effect(&mut a, &e, 0.0);
        assert_eq!(a[0], 0, "dark at the start of the cycle");
        let mut b = out;
        apply_effect(&mut b, &e, 2.0);
        assert_eq!(b[0], 200, "the look's full level halfway through a 4 second cycle");
    }

    #[test]
    fn chase_lights_one_at_a_time_when_spread() {
        let mut out = [0u8; UNIVERSE];
        out[0] = 255;
        out[1] = 255;
        let mut e = spec(EffectKind::Chase, vec![Member { dim: vec![1], ..Default::default() }, Member { dim: vec![2], ..Default::default() }]);
        e.spread = 1.0;
        apply_effect(&mut out, &e, 0.1);
        assert_eq!((out[0], out[1]), (255, 0));
    }

    #[test]
    fn strobe_is_capped_at_three_flashes_a_second() {
        let mut e = spec(EffectKind::Strobe, vec![Member { dim: vec![1], ..Default::default() }]);
        e.bpm = 600.0;
        e.beats = 0.25; // asks for 40 flashes a second
        let flashes = (0..1000)
            .map(|ms| {
                let mut out = [0u8; UNIVERSE];
                out[0] = 255;
                apply_effect(&mut out, &e, ms as f32 / 1000.0);
                out[0] > 0
            })
            .collect::<Vec<_>>()
            .windows(2)
            .filter(|w| !w[0] && w[1])
            .count();
        assert!(flashes <= 3, "{flashes} flashes in a second");
    }

    #[test]
    fn sweep_swings_around_where_the_look_points() {
        let mut out = [0u8; UNIVERSE];
        out[9] = 128; // pan coarse at centre, fine at 0
        let e = spec(EffectKind::Sweep, vec![Member { pan: Some((10, Some(11))), ..Default::default() }]);
        let mut q = out;
        apply_effect(&mut q, &e, 1.0); // a quarter cycle: the furthest right
        assert!(q[9] > 180, "swung right: {}", q[9]);
        let mut h = out;
        apply_effect(&mut h, &e, 2.0);
        assert!((127..=128).contains(&h[9]), "back through the middle: {}", h[9]);
    }

    #[test]
    fn rainbow_keeps_the_looks_brightness() {
        let mut out = [0u8; UNIVERSE];
        out[0] = 100;
        let e = spec(EffectKind::Rainbow, vec![Member { rgb: Some([1, 2, 3]), ..Default::default() }]);
        apply_effect(&mut out, &e, 0.0);
        assert_eq!((out[0], out[1], out[2]), (100, 0, 0), "red at the start, no brighter than the look");
    }

    #[test]
    fn a_looks_effects_swap_as_a_set() {
        let mut e = Engine::default();
        let t0 = Instant::now();
        let mk = |id: &str| EffectSpec { id: id.into(), ..spec(EffectKind::Pulse, vec![]) };
        apply_effects(&mut e, "look:", vec![mk("look:a"), mk("look:b")], t0);
        apply_effects(&mut e, "edit:", vec![mk("edit:z")], t0);
        apply_effects(&mut e, "look:", vec![mk("look:b")], t0);
        let ids: Vec<_> = e.effects.iter().map(|r| r.spec.id.clone()).collect();
        assert_eq!(ids, vec!["look:b", "edit:z"]);
    }

    #[test]
    fn a_tempo_change_carries_on_from_the_same_point() {
        let mut e = Engine::default();
        let t0 = Instant::now();
        let at = |bpm: f32| EffectSpec { id: "look:s".into(), bpm, ..spec(EffectKind::Sweep, vec![]) };
        apply_effects(&mut e, "look:", vec![at(120.0)], t0);
        let later = t0 + std::time::Duration::from_secs(10);
        let r = &e.effects[0];
        let before = later.duration_since(r.started).as_secs_f32() / cycle_secs(&r.spec);
        apply_effects(&mut e, "look:", vec![at(90.0)], later);
        let r = &e.effects[0];
        let after = later.duration_since(r.started).as_secs_f32() / cycle_secs(&r.spec);
        assert!((before - after).abs() < 1e-3, "phase {before} became {after}");
    }

    #[test]
    fn enttec_frame_is_label_6_with_start_code() {
        let mut f = [0u8; UNIVERSE];
        f[0] = 255;
        let p = enttec_packet(&f);
        assert_eq!(&p[..5], &[0x7E, 6, 0x01, 0x02, 0]);
        // Letting go turns the box to input: label 8, one data byte.
        assert_eq!(listen_packet(), [0x7E, 8, 1, 0, 1, 0xE7]);
        assert_eq!(p[5], 255);
        assert_eq!(*p.last().unwrap(), 0xE7);
        assert_eq!(p.len(), 512 + 6);
    }
}
