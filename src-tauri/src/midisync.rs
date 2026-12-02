//! Tempo and timecode from a backing-track rig on the MIDI input.
//!
//! Playback apps send MIDI clock (24 ticks a beat) and MIDI timecode
//! (quarter-frame messages, or a full frame when they jump). Read here so the
//! page gets a few updates a second instead of a hundred messages: the
//! Lighting page takes effect speed from the clock and runs sequences on the
//! timecode.

pub enum SyncEvent {
    /// Beats a minute, from the clock.
    Tempo(f64),
    /// Start/continue (true) or stop (false).
    Transport(bool),
    /// Seconds into the timecode.
    Timecode(f64),
}

const FPS: [f64; 4] = [24.0, 25.0, 29.97, 30.0];

#[derive(Default)]
pub struct SyncReader {
    ticks: std::collections::VecDeque<u64>,
    last_tempo_at: u64,
    last_bpm: f64,
    pieces: [u8; 8],
    seen: u8,
    last_tc_at: u64,
}

impl SyncReader {
    /// One MIDI message, with its time in microseconds. Clock and timecode
    /// are consumed here (Some only when it's worth telling the page).
    pub fn feed(&mut self, us: u64, msg: &[u8]) -> Option<SyncEvent> {
        match msg.first().copied()? {
            0xF8 => {
                self.ticks.push_back(us);
                while self.ticks.len() > 49 {
                    self.ticks.pop_front();
                }
                // A gap of over a second is a new start, not a slow tempo.
                if self.ticks.len() >= 2 && us.saturating_sub(self.ticks[self.ticks.len() - 2]) > 1_000_000 {
                    self.ticks.clear();
                    self.ticks.push_back(us);
                }
                if self.ticks.len() < 25 {
                    return None;
                }
                let span = (us - self.ticks[0]) as f64 / (self.ticks.len() - 1) as f64;
                let bpm = 60_000_000.0 / (span * 24.0);
                if !(20.0..=300.0).contains(&bpm) {
                    return None;
                }
                let moved = (bpm - self.last_bpm).abs() >= 0.5;
                if us.saturating_sub(self.last_tempo_at) >= 1_000_000 || (moved && us.saturating_sub(self.last_tempo_at) >= 250_000) {
                    self.last_tempo_at = us;
                    self.last_bpm = bpm;
                    return Some(SyncEvent::Tempo((bpm * 10.0).round() / 10.0));
                }
                None
            }
            0xFA | 0xFB => Some(SyncEvent::Transport(true)),
            0xFC => {
                self.ticks.clear();
                Some(SyncEvent::Transport(false))
            }
            0xF1 => {
                let d = *msg.get(1)?;
                let piece = (d >> 4) as usize & 7;
                self.pieces[piece] = d & 0x0F;
                self.seen |= 1 << piece;
                if piece != 7 || self.seen != 0xFF {
                    return None;
                }
                self.seen = 0;
                let p = &self.pieces;
                let frames = p[0] | (p[1] << 4);
                let secs = p[2] | (p[3] << 4);
                let mins = p[4] | (p[5] << 4);
                let hours = p[6] | ((p[7] & 1) << 4);
                let fps = FPS[((p[7] >> 1) & 3) as usize];
                // A full set arrives two frames after the time it names.
                let t = hours as f64 * 3600.0 + mins as f64 * 60.0 + secs as f64 + (frames as f64 + 2.0) / fps;
                if us.saturating_sub(self.last_tc_at) < 150_000 {
                    return None;
                }
                self.last_tc_at = us;
                Some(SyncEvent::Timecode(t))
            }
            // Full frame: F0 7F <dev> 01 01 hh mm ss ff F7, sent on a jump.
            0xF0 if msg.len() >= 10 && msg[1] == 0x7F && msg[3] == 0x01 && msg[4] == 0x01 => {
                let fps = FPS[((msg[5] >> 5) & 3) as usize];
                let t = (msg[5] & 0x1F) as f64 * 3600.0 + msg[6] as f64 * 60.0 + msg[7] as f64 + msg[8] as f64 / fps;
                self.seen = 0;
                self.last_tc_at = us;
                Some(SyncEvent::Timecode(t))
            }
            _ => None,
        }
    }
}

/// Clock, timecode and other system messages the page has no use for.
pub fn is_system(msg: &[u8]) -> bool {
    msg.first().map(|s| *s >= 0xF0).unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clock_gives_tempo() {
        let mut r = SyncReader::default();
        // 120 bpm: 24 ticks every 500 ms.
        let step = 500_000 / 24;
        let mut got = None;
        for i in 0..60u64 {
            if let Some(SyncEvent::Tempo(b)) = r.feed(10_000_000 + i * step, &[0xF8]) {
                got = Some(b);
            }
        }
        let b = got.expect("a tempo");
        assert!((b - 120.0).abs() < 0.6, "{b}");
    }

    #[test]
    fn quarter_frames_give_time() {
        let mut r = SyncReader::default();
        // 01:02:03, frame 10, at 25 fps (rate code 1).
        let (h, m, s, f) = (1u8, 2u8, 3u8, 10u8);
        let pieces = [f & 15, f >> 4, s & 15, s >> 4, m & 15, m >> 4, h & 15, (h >> 4) | (1 << 1)];
        let mut out = None;
        for (i, v) in pieces.iter().enumerate() {
            if let Some(SyncEvent::Timecode(t)) = r.feed(1_000_000 + i as u64 * 10_000, &[0xF1, ((i as u8) << 4) | v]) {
                out = Some(t);
            }
        }
        let t = out.expect("a time");
        assert!((t - (3723.0 + 12.0 / 25.0)).abs() < 1e-6, "{t}");
    }

    #[test]
    fn full_frame_jumps() {
        let mut r = SyncReader::default();
        let Some(SyncEvent::Timecode(t)) = r.feed(5, &[0xF0, 0x7F, 0x7F, 0x01, 0x01, 0x20 | 0, 1, 30, 0, 0xF7]) else { panic!() };
        assert!((t - 90.0).abs() < 1e-9);
        assert!(is_system(&[0xF8]) && !is_system(&[0x90, 60, 100]));
    }
}
