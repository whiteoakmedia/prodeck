use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub pp_host: String,
    pub pp_port: u16,
    pub pp_auto_connect: bool,
    /// View only: this ProDeck reads ProPresenter and never changes it (no
    /// triggers, clears, stage messages or playlist edits), for a second
    /// computer or a church that runs slides from Pro itself. Enforced in
    /// propresenter.rs, so nothing in the app can slip past it.
    pub pp_view_only: bool,
    /// Crew comms (intercom.rs): hold to talk between phones, iPads and
    /// camera tally stations. Off by default: a church with its own intercom
    /// (a Hollyland, a Clear-Com) shouldn't find a second one on every phone.
    pub comms_enabled: bool,
    pub audio_input: Option<String>,
    pub whisper_bin: Option<String>,
    pub whisper_model: Option<String>,
    pub captions_enabled: bool,
    pub osc_port: u16,
    pub midi_port: Option<String>,
    pub relay_url: String,
    pub device_name: String,
    pub theme: String,
    pub pco_app_id: Option<String>,
    pub pco_secret: Option<String>,
    /// Client ID of the church's OWN Planning Center OAuth application, when
    /// they'd rather not connect through ProDeck's. Not a secret — a public
    /// OAuth application has no secret, which is the whole point of the flow
    /// in `pcoauth`. Empty means "use ProDeck's own application".
    pub pco_client_id: Option<String>,
    pub spl_calibration: f64,
    /// Sound-level-meter time weighting for the SPL readout: "slow" (1 s, what
    /// rooms and music are normally measured on, and what a handheld is usually
    /// set to) or "fast" (125 ms). Matching the handheld is what makes a
    /// calibration figure repeatable.
    pub spl_time_weighting: String,
    /// Frequency weighting for the SPL readout: "a" (default), "c" or "z".
    /// A is the only one comparable to a published exposure limit, which is
    /// why it is the default; C is measured alongside it regardless, because
    /// C minus A is the size of the low end.
    pub spl_freq_weighting: String,
    /// Browser access: serve the dashboards over HTTP on the LAN.
    pub web_enabled: bool,
    pub web_port: u16,
    /// Admin access password — full control (the booth owner's tier).
    pub web_password: String,
    /// Member access password — dashboards, streams, and TEAM chat only; no
    /// stage/confidence sends, no control commands. Empty = tier disabled.
    pub web_member_password: String,
    /// Rotatable crew-invite token: a ?join=<token> link grants MEMBER-tier
    /// gateway access with no password typing. Rotating it kills every old
    /// link. Empty = feature off.
    pub web_invite_token: String,
    /// Epoch-ms until which /join will hand out the crew token. 0 = closed.
    /// /join cannot authenticate its caller — a printed poster has no password
    /// — so instead of being permanently open to anyone who can reach the
    /// gateway, it answers only inside a window the booth opens on purpose.
    #[serde(default)]
    pub crew_join_until_ms: u64,
    /// The roles this church uses ("Camera 1", "Audio A2", "Lyrics"…). Roles
    /// are still free text on a person; this list is offered as suggestions
    /// wherever a role is typed, so the leader board and the role chat channels
    /// don't fragment into "Camera 1", "Cam 1" and "camera1".
    #[serde(default = "default_crew_roles")]
    pub crew_roles: Vec<String>,
    /// Bearer token the booth uses to push tokens/extras to the crew-edge
    /// worker (your-domain/edge). Empty = edge push off.
    pub edge_admin_token: String,
    /// Google Gemini API key (AI Studio). Used to make Auto‑Follow smarter:
    /// Gemini matches the noisy live transcript against the known slide lyrics.
    /// Stays on this machine; never sent to browser clients.
    /// Google Analytics 4 realtime viewer count for the Church Online watch
    /// page. Property id is the numeric one from GA4 Admin, NOT the G- id.
    /// Empty = feature off.
    #[serde(default)]
    pub ga4_property_id: String,
    /// Absolute path to the service-account JSON key. The key never leaves
    /// this machine and is never sent to browser clients.
    #[serde(default)]
    pub ga4_key_path: String,
    /// Optional page filter, e.g. "watch" — narrows the count to the watch
    /// page instead of the whole site. Empty = whole property.
    #[serde(default)]
    pub ga4_page_filter: String,
    /// Desk watchdog: page THIS crew user id with any change made on the
    /// Avantis surface (mute/fader/scene/name). Empty = watchdog off.
    #[serde(default)]
    pub avantis_watch_user: String,
    /// Armed = changes are paged; disarmed = changes are discarded. Disarm on
    /// Sundays — a mixed service is thousands of legitimate moves.
    #[serde(default)]
    pub avantis_watch_armed: bool,
    /// The public origin volunteers reach from anywhere (your tunnel/domain,
    /// e.g. "https://booth.yourchurch.org"). Empty = no public origin: edge
    /// push stays off and links use the LAN address.
    #[serde(default)]
    pub public_url: String,
    /// Secure local address (localhttps.rs): the name this booth claimed under
    /// local.prodeck.live, e.g. "stjohns". Empty = none claimed.
    #[serde(default)]
    pub local_name: String,
    /// The claim's secret, which proves the name is this booth's. Booth only:
    /// never sent to a browser, never changeable from one.
    #[serde(default)]
    pub local_secret: String,
    /// The address phones reach this computer at, when it has several (Wi-Fi
    /// and a Dante network, say). Empty = the one on the default route.
    #[serde(default)]
    pub local_ip: String,
    /// Written by the booth while it serves the secure local address, e.g.
    /// "https://stjohns.local.prodeck.live". Links and QR codes use it when
    /// there's no public_url. Empty = not serving.
    #[serde(default)]
    pub local_url: String,
    /// Crew address (crewcloud.rs, design/CREW_ADDRESS.md): this booth's crew
    /// reach it from anywhere at <name>-crew.prodeck.live, and see the last
    /// plan, checklists and chat it sent while it's off. On unless turned off
    /// in Settings, Crew & screens.
    pub crew_cloud: bool,
    /// The name, when the booth claimed one just for the crew address (no
    /// secure local address). With a secure local address, that name is used.
    pub crew_name: String,
    /// The crew name's claim secret. Booth only, like local_secret.
    pub crew_secret: String,
    /// Written by the booth: "https://<name>-crew.prodeck.live". Empty = off.
    pub crew_url: String,
    pub gemini_api_key: Option<String>,
    /// "Ask ProDeck" troubleshooter (design/TROUBLESHOOTER.md). Secret; the
    /// gateway strips it and pins it on browser round-trips.
    pub assist_api_key: Option<String>,
    pub assist_model: String,
    /// Anthropic workspace id (wrkspc_…). Needed only for account-level keys,
    /// which the API refuses without it; a workspace-scoped key leaves it blank.
    pub assist_workspace_id: String,
    /// Crew phones may ask (the booth always can).
    pub assist_members: bool,
    /// Calls per calendar month before the booth refuses; 0 = no cap.
    pub assist_monthly_cap: u32,
    /// When true (and a key is set), Auto‑Follow uses Gemini to pick the slide,
    /// falling back to the local token matcher if Gemini is unavailable.
    pub gemini_match_enabled: bool,
    /// Auto-Follow's model pick (design/AUTOFOLLOW.md) — same Anthropic key as
    /// the troubleshooter, its own model and monthly cap. "" = Haiku.
    pub follow_model: String,
    pub follow_monthly_cap: u32,
    /// Whisper's encoder context (0 = the full 30 s). 768 ≈ 15 s — enough for
    /// a 4 s window, and about half the time on Apple Silicon.
    pub whisper_audio_ctx: u32,
    /// 1-based input channels Follow listens to. Empty = the overflow
    /// ("Listen") channels when set — a board mix is far cleaner than room
    /// mics — else the measurement channels.
    pub caption_channels: Vec<u32>,
    /// The playback rig's click and guide on the audio input (1-based; 0 =
    /// not routed). With them Follow knows the beat and hears the section
    /// cues ("Verse 2", "Chorus") a bar before each section.
    pub follow_click_channel: u32,
    pub follow_guide_channel: u32,
    /// The kick drum's channel on the audio input (1-based; 0 = not used):
    /// Lighting takes the band's tempo from it when there's no click.
    pub lighting_kick_channel: u32,
    /// MIDI input carrying Playback's MIDI Clock (e.g. "Network RTP Session 4").
    /// None = not used. ProDeck keeps its network session connected.
    pub follow_midi_port: Option<String>,
    /// Autopilot: the speech mics follow the plan (lapel for the message,
    /// MC for transitions). Desk channel ids, the Dante channels their
    /// pre-fader feeds land on (0 = none: never auto-close, remind instead),
    /// and the plan words that call each (empty = defaults).
    pub autopilot_speech: bool,
    pub autopilot_lapel: String,
    pub autopilot_mc: String,
    pub autopilot_lapel_audio: u32,
    pub autopilot_mc_audio: u32,
    pub autopilot_lapel_words: String,
    pub autopilot_mc_words: String,
    /// The lapel is parked with its fader down: opening brings it to this
    /// (dB) and the ride works ±6 dB around it.
    pub autopilot_lapel_home_db: f32,
    /// Hold the room in the worship band during songs with this fader
    /// (±3 dB of its home), and the message band via the lapel ride.
    pub autopilot_room: bool,
    pub autopilot_room_fader: String,
    pub autopilot_room_home_db: f32,
    pub autopilot_worship_min: f32,
    pub autopilot_worship_max: f32,
    pub autopilot_message_min: f32,
    pub autopilot_message_max: f32,
    /// The automix's moves: one line per moment ("verse: EGs -3, KEYs -2").
    /// Empty = the built-in defaults.
    pub automix_rules: String,
    /// The FX DCA the automix mutes when a song ends (Playback stops, or the
    /// plan leaves the songs) and unmutes when the next one starts. "" = off.
    pub automix_fx_mute: String,
    /// The BGV rider: the group rides up when a backing singer (any vocal
    /// mic but the lead's) sings, and tucks this many dB when none do.
    pub automix_bgv_ride: bool,
    pub automix_bgv_name: String,
    pub automix_bgv_tuck: f32,
    /// Instruments by their own direct-out feeds: "EGs: 17, 18; KEYs: 20".
    /// Lifts the one carrying an instrumental, trims one that dug in.
    pub automix_feeds_on: bool,
    pub automix_feeds: String,
    /// Which of this desk's faders plays each part the automix knows
    /// ("eg" → "Guitars", "bass" → "ch 12"), set by the Automix setup wizard.
    /// Empty = the names in the rules as written (EGs, KEYs, AGs…).
    pub automix_roles: std::collections::HashMap<String, String>,
    /// The weekly stream report: records the stream mix's loudness, tone and
    /// width from these input channels (L, R) whenever it carries sound.
    pub stream_report_on: bool,
    pub stream_report_channels: Vec<u32>,
    /// What the encoder adds or takes away (the YouTube loudness minus the
    /// feed's), so the report can speak in stream terms.
    pub stream_report_offset_db: f32,
    /// Multitrack recording. Volume: "" = this Mac (~/Music/ProDeck
    /// Recordings), else a drive's mount point ("/Volumes/SSD") — recordings
    /// go in its "ProDeck Recordings" folder; if it isn't plugged in, this Mac.
    pub multitrack_volume: String,
    /// Track names by input number ("9" → "Kick IN"); unnamed = "In 09".
    pub multitrack_names: std::collections::HashMap<String, String>,
    /// What feeds each input, for the Recording page ("Avantis Dante 14 ·
    /// HH direct out").
    pub multitrack_sources: std::collections::HashMap<String, String>,
    /// Start with the service (plan goes live / Playback plays) and stop
    /// after it; manual keys always work.
    pub multitrack_auto: bool,
    /// Delete tracks that were digital silence the whole session.
    pub multitrack_drop_silent: bool,
    /// Record from this input device instead of ProDeck's audio input — a
    /// console's USB audio (X32 X-USB, SQ, TF…) or an interface. None/"" =
    /// the audio input ProDeck already listens to.
    pub multitrack_device: Option<String>,
    /// Multi-channel (Dante) routing — 1-based channel numbers on the audio input
    /// device. The measurement engine (SPL/RTA/LUFS) mixes these channels; empty
    /// means "all channels" (legacy behaviour).
    pub audio_measure_channels: Vec<u32>,
    /// Channels mixed into the overflow / "Listen" stream. Empty = overflow off.
    pub audio_overflow_channels: Vec<u32>,
    /// Vocal-mic watch: ProDeck mic number -> 1-based channel on the audio
    /// input. The desk can't answer "is this mic live?" — Allen & Heath's MIDI
    /// control protocol carries mutes and faders but no metering — so each
    /// watched mic is routed to its own Dante channel and metered here.
    /// Empty = the watch is off.
    pub audio_mic_channels: std::collections::HashMap<String, u32>,
    /// Auto-send the live song's key to a backing-track / vocal-tune rig as the
    /// pitch class (0–11). OSC goes to keysend_osc_host:port (empty host = off);
    /// MIDI Program Change (+ optional CC) goes out keysend_midi_port (None = off).
    pub keysend_enabled: bool,
    pub keysend_osc_host: String,
    pub keysend_osc_port: u16,
    pub keysend_midi_port: Option<String>,
    pub keysend_midi_channel: u8,
    pub keysend_cc: i32,
    /// TapLink: push the current service moment (tap:<keyword> in slide notes)
    /// to the taplink-edge worker so NFC taps land on the right page. The token
    /// stays on this machine; tap_* commands aren't exposed to web clients.
    pub tap_enabled: bool,
    pub tap_edge_url: String,
    pub tap_token: String,
    /// Avantis console mirror (MIDI over TCP, port 51325). Phase 1 is
    /// read-only: ProDeck listens to mutes/faders/scene and queries names —
    /// it never sends control messages to the desk.
    /// OBS Studio over obs-websocket 5 — what is actually going out of the
    /// building (scene, live/recording, dropped frames).
    pub obs_enabled: bool,
    pub obs_host: String,
    /// obs-websocket port; 4455 is the OBS default. 0 = default.
    pub obs_port: u16,
    /// Set in OBS under Tools -> WebSocket Server Settings. Empty = OBS has
    /// authentication turned off.
    pub obs_password: String,
    /// OpenLP, the free presentation app (openlp.rs): its Remote on port 4316.
    pub openlp_enabled: bool,
    pub openlp_host: String,
    /// 0 = OpenLP's default, 4316.
    pub openlp_port: u16,
    /// Only needed when OpenLP's Remote has a password: user (openlp) and password.
    pub openlp_user: String,
    pub openlp_password: String,
    /// What the church has (src/lib/gear.ts ids: "propresenter", "desk"...).
    /// Decides which pages, Settings cards and tiles show; anything set up
    /// shows anyway. Only the front end reads it.
    pub gear: Vec<String>,
    /// The list has been picked (first-run setup, Settings, or filled in
    /// once from what was set up). False = show everything.
    pub gear_set: bool,
    /// "Show everything", whatever the list says.
    pub gear_all: bool,
    /// Chroma-Q Vista 3 lighting desk (vista.rs): dashboard buttons that fire
    /// it over OSC (R5 and newer) or MIDI Show Control.
    pub vista_enabled: bool,
    /// The Vista computer's address, for OSC.
    pub vista_host: String,
    /// Vista's OSC receive port. 0 = 8000.
    pub vista_port: u16,
    /// Which virtual EX the playback buttons are on (1 = the first one added).
    pub vista_ex: u32,
    /// MIDI output that reaches Vista, for MIDI Show Control. Empty = none.
    pub vista_midi_out: String,
    /// Vista's MIDI device ID (Preferences, MIDI Input). 127 = every device.
    pub vista_msc_device: u8,
    pub vista_buttons: Vec<VistaButton>,
    /// Blackmagic ATEM switcher (atem.rs). Off until a church ticks it on and
    /// types the address; nothing touches the network before that.
    pub atem_enabled: bool,
    /// The switcher's IP address or name (port 9910 is fixed by the protocol).
    pub atem_host: String,
    /// Which M/E to show and drive, 0-based. Most church switchers have one.
    pub atem_me: u8,
    /// Sleep guard: keep the Mac from idling/sleeping while ProDeck runs
    /// (Settings → Reliability). Default on — a booth Mac that sleeps takes
    /// everything in the room down with it.
    pub keep_awake: bool,
    pub avantis_enabled: bool,
    pub avantis_host: String,
    /// Which Allen & Heath console: "avantis" (default), "dlive", or "sq".
    /// Picks the MIDI dialect and the channel address map.
    pub avantis_model: String,
    /// TCP port: 51325 for Avantis, a dLive MixRack, or SQ; 51328 for a dLive
    /// Surface. 0 = default.
    pub avantis_port: u16,
    /// Base MIDI channel (1-based, as shown on the desk under
    /// Utility → Control → MIDI). Avantis spans base..base+4; max base is 12.
    pub avantis_midi_base: u8,
    /// Local names for desk scenes ("1" → "Pre-service") — the protocol only
    /// carries numbers, so the labels live here.
    pub avantis_scene_labels: std::collections::HashMap<String, String>,
    /// Scenes that switch an outboard processing rig (Waves) on and off, so
    /// ProDeck can say which state the desk is in from the last recall. 0 = unset.
    pub avantis_waves_on_scene: u32,
    pub avantis_waves_off_scene: u32,
    /// Desk softkeys → crew pages. A softkey configured on the Avantis to send
    /// a custom MIDI note (on a channel OUTSIDE the base..base+4 range, so it
    /// can never read as a mute) fires a page to the mapped crew.
    pub avantis_softkeys: Vec<AvantisSoftkey>,
    /// Lobby TVs auto-restore. When set, a booth-side watchdog re-triggers
    /// this playlist item onto the announcements layer whenever the layer is
    /// EMPTY — ProPresenter boots dark, and the lobby TVs shouldn't stay dark
    /// with it. Empty playlist uuid = auto-restore off.
    pub lobby_auto_playlist: String,
    pub lobby_auto_index: u64,
    /// Display label only (what the widget shows as the standing loop).
    pub lobby_auto_name: String,
    /// Auto check-in via geolocation: the building's coordinates + radius in
    /// meters. Both blank = the geo path is off and phones never prompt for
    /// location (the wifi/IP path needs no configuration at all).
    pub church_lat: String,
    pub church_lng: String,
    pub checkin_radius_m: u32,
    /// Page crew who haven't checked in when their per-position call time
    /// (PCO Setup → "Check-in times") arrives on a service day.
    pub checkin_nudge: bool,
    /// Send crash and error reports to White Oak Media (Sentry). On unless
    /// the church turns it off; read once at launch by `crashreport::init`.
    pub crash_reports: bool,
    /// Church Online Platform: the church's ChOP address, e.g.
    /// "yourchurch.online.church" or its own domain. Empty = off.
    pub chop_domain: String,
    /// The church's webhook inbox on White Oak's relay, and its token.
    pub chop_inbox: String,
    pub chop_inbox_token: String,
    /// Crew to page about online prayer requests / salvation responses.
    pub chop_page_to: Vec<String>,
    pub chop_page_prayer: bool,
    pub chop_page_salvation: bool,
    /// Walk-in music: "spotify", "music" (Apple's Music app) or "" (off).
    pub music_app: String,
    /// What Start walk-in plays: a Spotify link, or a Music playlist name.
    pub music_playlist: String,
    /// The app's volume (0-100) walk-in music fades up to.
    pub music_volume: u32,
    /// Fade the music out so it's silent as each service starts.
    pub music_auto_fade: bool,
    /// How long that fade takes, in seconds.
    pub music_fade_secs: u32,
    /// Be silent this many seconds before each service time, not right at it:
    /// for a countdown with its own audio in the last minutes.
    pub music_fade_lead_secs: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct AvantisSoftkey {
    /// 1-based MIDI channel the softkey transmits on.
    pub midi_channel: u8,
    pub note: u8,
    /// Page body, e.g. "FOH needs the producer at the desk".
    pub body: String,
    /// Crew user ids to page; empty = every approved crew member.
    pub recipients: Vec<String>,
}

impl Default for AvantisSoftkey {
    fn default() -> Self {
        Self { midi_channel: 1, note: 0, body: String::new(), recipients: Vec::new() }
    }
}

/// One Vista button on the dashboard. `kind` says what it does and which
/// fields it reads: go (cue, list), release (list), fire (cue = snapshot),
/// release_all, blackout, restore (MIDI Show Control); playback (panel, bank,
/// row, col), grid (grid, row, col), spb (spb), gm (level 0 to 100) (OSC).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(default)]
pub struct VistaButton {
    pub label: String,
    /// A colour name the tile knows ("red", "blue"...). Empty = plain.
    pub color: String,
    pub kind: String,
    pub cue: String,
    pub list: String,
    pub panel: u8,
    pub bank: u8,
    pub row: u8,
    pub col: u8,
    pub grid: u32,
    pub spb: String,
    pub level: u8,
}

fn default_crew_roles() -> Vec<String> {
    ["Producer", "ProPresenter", "Audio", "Camera 1", "Camera 2", "Lighting", "Stage", "Livestream"]
        .iter()
        .map(|s| s.to_string())
        .collect()
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            public_url: String::new(),
            local_name: String::new(),
            local_secret: String::new(),
            local_ip: String::new(),
            local_url: String::new(),
            crew_cloud: true,
            crew_name: String::new(),
            crew_secret: String::new(),
            crew_url: String::new(),
            crew_join_until_ms: 0,
            crew_roles: default_crew_roles(),
            avantis_watch_user: String::new(),
            avantis_watch_armed: false,
            ga4_property_id: String::new(),
            ga4_key_path: String::new(),
            ga4_page_filter: String::new(),
            pp_host: "localhost".into(),
            pp_port: 1025,
            pp_auto_connect: false,
            pp_view_only: false,
            comms_enabled: false,
            audio_input: None,
            whisper_bin: detect_whisper_bin(),
            whisper_model: detect_whisper_model(),
            captions_enabled: false,
            osc_port: 8010,
            midi_port: None,
            relay_url: String::new(),
            device_name: default_device_name(),
            theme: "dark".into(),
            pco_app_id: None,
            pco_secret: None,
            pco_client_id: None,
            spl_calibration: 100.0,
            spl_time_weighting: "slow".into(),
            spl_freq_weighting: "a".into(),
            web_enabled: false,
            web_port: 8088,
            web_password: String::new(),
            web_member_password: String::new(),
            web_invite_token: String::new(),
            edge_admin_token: String::new(),
            gemini_api_key: None,
            assist_api_key: None,
            assist_model: String::new(),
            assist_workspace_id: String::new(),
            assist_members: true,
            assist_monthly_cap: 500,
            gemini_match_enabled: false,
            follow_model: String::new(),
            follow_monthly_cap: 2000,
            whisper_audio_ctx: 768,
            caption_channels: Vec::new(),
            follow_click_channel: 0,
            follow_guide_channel: 0,
            lighting_kick_channel: 0,
            follow_midi_port: None,
            autopilot_speech: false,
            autopilot_lapel: String::new(),
            autopilot_mc: String::new(),
            autopilot_lapel_audio: 0,
            autopilot_mc_audio: 0,
            autopilot_lapel_words: String::new(),
            autopilot_mc_words: String::new(),
            autopilot_lapel_home_db: -5.0,
            autopilot_room: false,
            autopilot_room_fader: "dca:16".into(),
            autopilot_room_home_db: 0.0,
            autopilot_worship_min: 90.0,
            autopilot_worship_max: 93.0,
            autopilot_message_min: 65.0,
            autopilot_message_max: 70.0,
            automix_rules: String::new(),
            automix_fx_mute: String::new(),
            automix_bgv_ride: true,
            automix_bgv_name: "BGVs".into(),
            automix_bgv_tuck: -6.0,
            automix_feeds_on: true,
            automix_feeds: String::new(),
            automix_roles: std::collections::HashMap::new(),
            stream_report_on: true,
            stream_report_channels: Vec::new(),
            stream_report_offset_db: 0.0,
            multitrack_volume: String::new(),
            multitrack_names: std::collections::HashMap::new(),
            multitrack_sources: std::collections::HashMap::new(),
            multitrack_auto: false,
            multitrack_drop_silent: true,
            multitrack_device: None,
            audio_measure_channels: Vec::new(),
            audio_overflow_channels: Vec::new(),
            audio_mic_channels: std::collections::HashMap::new(),
            keysend_enabled: false,
            keysend_osc_host: String::new(),
            keysend_osc_port: 12321,
            keysend_midi_port: None,
            keysend_midi_channel: 1,
            keysend_cc: -1,
            tap_enabled: false,
            tap_edge_url: String::new(),
            tap_token: String::new(),
            obs_enabled: false,
            obs_host: String::new(),
            obs_port: 4455,
            obs_password: String::new(),
            openlp_enabled: false,
            openlp_host: String::new(),
            openlp_port: 4316,
            openlp_user: String::new(),
            openlp_password: String::new(),
            gear: Vec::new(),
            gear_set: false,
            gear_all: false,
            vista_enabled: false,
            vista_host: String::new(),
            vista_port: 8000,
            vista_ex: 1,
            vista_midi_out: String::new(),
            vista_msc_device: 127,
            vista_buttons: Vec::new(),
            atem_enabled: false,
            atem_host: String::new(),
            atem_me: 0,
            keep_awake: true,
            avantis_enabled: false,
            avantis_host: String::new(),
            avantis_model: "avantis".into(),
            avantis_port: 51325,
            avantis_midi_base: 12,
            avantis_scene_labels: std::collections::HashMap::new(),
            avantis_waves_on_scene: 0,
            avantis_waves_off_scene: 0,
            avantis_softkeys: Vec::new(),
            lobby_auto_playlist: String::new(),
            lobby_auto_index: 0,
            lobby_auto_name: String::new(),
            church_lat: String::new(),
            church_lng: String::new(),
            checkin_radius_m: 150,
            checkin_nudge: false,
            crash_reports: true,
            chop_domain: String::new(),
            chop_inbox: String::new(),
            chop_inbox_token: String::new(),
            chop_page_to: Vec::new(),
            chop_page_prayer: true,
            chop_page_salvation: true,
            music_app: String::new(),
            music_playlist: String::new(),
            music_volume: 60,
            music_auto_fade: true,
            music_fade_secs: 15,
            music_fade_lead_secs: 0,
        }
    }
}

pub type SettingsState = Mutex<Settings>;

pub(crate) fn config_dir() -> PathBuf {
    let mut dir = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
    dir.push("ProDeck");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

/// Crash-safe JSON persistence. All the app's data files were written with a
/// bare fs::write — two threads (the app + a web-gateway request) could tear
/// the file, and a crash mid-write left invalid JSON that load() silently
/// turned into Null, wiping the data on the next save. Serialize writers and
/// write temp-then-rename so the file on disk is always a complete document.
static FILE_IO: Mutex<()> = Mutex::new(());

fn write_json_atomic(path: PathBuf, json: String) -> Result<(), String> {
    let _guard = FILE_IO.lock().unwrap_or_else(|p| p.into_inner());
    write_locked(&path, &json)
}

/// How stale the rolling backup may get before the next write refreshes it.
/// Long enough that a mistaken erase (which the autosave would otherwise copy
/// into the backup within seconds) stays recoverable for a while.
const BACKUP_MAX_AGE_SECS: u64 = 600;

/// Atomic write that also keeps one previous-generation copy alongside.
///
/// Used for service tracking, where the file is irreplaceable: it's the only
/// record of what actually happened in past services. The backup is time-gated
/// rather than per-write, so a bad write or an accidental Reset doesn't
/// immediately overwrite the last good copy (the autosave runs every 4s).
pub(crate) fn write_json_atomic_backed_up(path: PathBuf, json: String) -> Result<(), String> {
    let _guard = FILE_IO.lock().unwrap_or_else(|p| p.into_inner());
    let bak = path.with_extension("bak.json");
    let stale = match std::fs::metadata(&bak) {
        Ok(m) => m
            .modified()
            .ok()
            .and_then(|t| t.elapsed().ok())
            .map(|age| age.as_secs() >= BACKUP_MAX_AGE_SECS)
            .unwrap_or(true),
        Err(_) => true, // no backup yet
    };
    // Only ever back up a file that parses — copying a corrupt file over the
    // last good copy is precisely the failure this exists to prevent.
    if stale && path.exists() {
        if let Ok(cur) = std::fs::read_to_string(&path) {
            if serde_json::from_str::<serde_json::Value>(&cur).is_ok() {
                let _ = std::fs::write(&bak, &cur);
            }
        }
    }
    write_locked(&path, &json)
}

/// The data folder (`~/Library/Application Support/ProDeck`).
pub(crate) fn data_dir() -> PathBuf {
    config_dir()
}
pub(crate) fn data_dir_display() -> String {
    config_dir().display().to_string()
}
/// Atomic text write (temp + fsync + rename) for callers outside this module.
/// Atomic text write. Takes the same FILE_IO lock `write_json_atomic` does:
/// without it, a restore writing tracking.json while the running app's 4-second
/// autosave writes the same file had both threads creating the SAME temp path,
/// interleaving their writes, and renaming a torn document into place over the
/// only record of what happened in past services.
pub(crate) fn write_text_atomic(path: &PathBuf, text: &str) -> Result<(), String> {
    let _guard = FILE_IO.lock().unwrap_or_else(|p| p.into_inner());
    write_locked(path, text)
}

fn write_locked(path: &PathBuf, json: &str) -> Result<(), String> {
    use std::io::Write;
    let tmp = path.with_extension("json.tmp");
    // fsync before the rename: without it a power cut can leave the rename
    // durable but the bytes not, i.e. an empty file where the data was.
    let mut f = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
    f.write_all(json.as_bytes()).map_err(|e| e.to_string())?;
    f.sync_all().map_err(|e| e.to_string())?;
    drop(f);
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn config_path() -> PathBuf {
    config_dir().join("settings.json")
}

fn dashboards_path() -> PathBuf {
    config_dir().join("dashboards.json")
}

/// Dashboards are stored as opaque JSON so the widget/layout schema can live
/// entirely in the frontend and evolve without touching Rust.
#[tauri::command]
pub fn load_dashboards() -> Result<serde_json::Value, String> {
    // Strict: a corrupt file must not be indistinguishable from "no file yet".
    // Flattening both to Null meant the frontend seeded factory defaults and
    // then persisted them over the real data on the next edit.
    read_json_strict(&dashboards_path(), "dashboards.json")
}

#[tauri::command]
pub fn save_dashboards(data: serde_json::Value) -> Result<(), String> {
    let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    write_json_atomic_backed_up(dashboards_path(), json)
}

fn lighting_path() -> PathBuf {
    config_dir().join("lighting.json")
}

/// ProDeck Lighting's show (patch, groups, looks, cues), opaque JSON owned by
/// the Lighting screens, like dashboards.
#[tauri::command]
pub fn load_lighting() -> Result<serde_json::Value, String> {
    read_json_strict(&lighting_path(), "lighting.json")
}

#[tauri::command]
pub fn save_lighting(data: serde_json::Value) -> Result<(), String> {
    let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    write_json_atomic_backed_up(lighting_path(), json)
}

fn pco_data_path() -> PathBuf {
    config_dir().join("pco.json")
}

/// Planning Center local state (selected plan + mic assignments), kept as
/// opaque JSON owned by the frontend.
#[tauri::command]
pub fn load_pco_data() -> Result<serde_json::Value, String> {
    // Strict: a corrupt file must not be indistinguishable from "no file yet".
    // Flattening both to Null meant the frontend seeded factory defaults and
    // then persisted them over the real data on the next edit.
    read_json_strict(&pco_data_path(), "pco.json")
}

#[tauri::command]
pub fn save_pco_data(data: serde_json::Value) -> Result<(), String> {
    let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    write_json_atomic_backed_up(pco_data_path(), json)
}

fn soundcheck_layout_path() -> PathBuf {
    config_dir().join("soundcheck-layout.json")
}

/// The soundcheck layout: which console input and which of this Mac's Dante
/// outputs each channel uses for Virtual SoundCheck. Worked out once from the
/// Sunday routing and then kept, so one Dante preset fits every recording.
/// Opaque JSON owned by the frontend (src/lib/soundcheckSheet.ts).
#[tauri::command]
pub fn load_soundcheck_layout() -> Result<serde_json::Value, String> {
    read_json_strict(&soundcheck_layout_path(), "soundcheck-layout.json")
}

#[tauri::command]
pub fn save_soundcheck_layout(data: serde_json::Value) -> Result<(), String> {
    let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    write_json_atomic_backed_up(soundcheck_layout_path(), json)
}

fn checklists_path() -> PathBuf {
    config_dir().join("checklists.json")
}

/// App-wide checklists (with due dates), owned by the frontend as opaque JSON.
#[tauri::command]
pub fn load_checklists() -> Result<serde_json::Value, String> {
    // Strict: a corrupt file must not be indistinguishable from "no file yet".
    // Flattening both to Null meant the frontend seeded factory defaults and
    // then persisted them over the real data on the next edit.
    read_json_strict(&checklists_path(), "checklists.json")
}

#[tauri::command]
pub fn save_checklists(data: serde_json::Value, app: tauri::AppHandle) -> Result<(), String> {
    let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    write_json_atomic_backed_up(checklists_path(), json)?;
    // Tell the phones. Only the phone->booth direction announced itself, so a
    // volunteer's list stayed stale until they reloaded the app.
    use tauri::Emitter;
    app.emit("checklist:changed", serde_json::json!({})).ok();
    Ok(())
}

fn routing_path() -> PathBuf {
    config_dir().join("routing.json")
}

/// System signal-routing map (chains of hops with troubleshooting steps),
/// owned by the frontend as opaque JSON. Read by every web tier so volunteer
/// phones/laptops can see the chain; writes stay booth-only like the rest.
#[tauri::command]
pub fn load_routing() -> Result<serde_json::Value, String> {
    // Strict: a corrupt file must not be indistinguishable from "no file yet".
    // Flattening both to Null meant the frontend seeded factory defaults and
    // then persisted them over the real data on the next edit.
    read_json_strict(&routing_path(), "routing.json")
}

#[tauri::command]
pub fn save_routing(data: serde_json::Value, app: tauri::AppHandle) -> Result<(), String> {
    let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    write_json_atomic_backed_up(routing_path(), json)?;
    // Phones hold the map for the troubleshooter; a booth edit reaches them
    // the same way a checklist edit does.
    use tauri::Emitter;
    app.emit("routing:changed", serde_json::json!({})).ok();
    Ok(())
}

fn tracking_path() -> PathBuf {
    config_dir().join("tracking.json")
}

/// Service-tracking history (planned vs actual + SPL per item), keyed by plan.
///
/// Errors are NOT flattened into "no data". A missing file means a fresh
/// install and returns null; anything else — unreadable, truncated, corrupt —
/// returns Err so the caller can refuse to persist over it. Returning null for
/// a corrupt file is what silently destroyed history: the store started empty
/// and the next 4-second autosave wrote that emptiness back over the real file.
#[tauri::command]
pub fn load_tracking() -> Result<serde_json::Value, String> {
    read_json_strict(&tracking_path(), "tracking.json")
}

/// Load a typed store, treating "unreadable" as different from "absent".
///
/// The crew roster, the morning's check-ins and the position-file index all
/// used `.ok().and_then(parse).unwrap_or_default()`, which cannot tell a
/// missing file from a broken one. A corrupt roster therefore booted the booth
/// with zero crew and every phone signed out — and the first person to
/// re-register persisted that one-user store on top, permanently destroying
/// every account, PIN, PCO name link and outstanding invite.
///
/// Keep the unreadable file, try the rolling backup, and only then start empty.
pub(crate) fn load_store_or_backup<T>(path: &PathBuf, label: &str) -> T
where
    T: serde::de::DeserializeOwned + Default,
{
    let raw = match std::fs::read_to_string(path) {
        Ok(r) => r,
        Err(_) => return T::default(), // genuinely absent: first run
    };
    match serde_json::from_str::<T>(&raw) {
        Ok(v) => v,
        Err(e) => {
            crate::diag::log(format!("[{label}] could not be parsed: {e}"));
            let bak = path.with_extension("bak.json");
            if let Some(v) = std::fs::read_to_string(&bak)
                .ok()
                .and_then(|b| serde_json::from_str::<T>(&b).ok())
            {
                crate::diag::log(format!("[{label}] recovered from the previous save"));
                return v;
            }
            let kept = path.with_extension(format!("corrupt-{}.json", crate::identity::now_ms()));
            let _ = std::fs::write(&kept, &raw);
            crate::diag::log(format!(
                "[{label}] no usable backup — kept {} and starting empty",
                kept.display()
            ));
            T::default()
        }
    }
}

/// Read a data file, distinguishing "not there yet" from "there but broken".
/// Missing → Ok(null); unreadable or unparseable → Err, so the caller can stop
/// writing instead of persisting an empty store over recoverable data.
fn read_json_strict(path: &PathBuf, name: &str) -> Result<serde_json::Value, String> {
    match std::fs::read_to_string(path) {
        Ok(s) => serde_json::from_str(&s).map_err(|e| {
            let bak = path.with_extension("bak.json");
            let hint = if bak.exists() {
                format!(" A backup from the previous save is at {}.", bak.display())
            } else {
                String::new()
            };
            format!("{name} could not be parsed ({e}).{hint}")
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(serde_json::Value::Null),
        Err(e) => Err(format!("{name} could not be read ({e}).")),
    }
}

#[tauri::command]
pub fn save_tracking(data: serde_json::Value) -> Result<(), String> {
    let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    write_json_atomic_backed_up(tracking_path(), json)
}

fn schedules_path() -> PathBuf {
    config_dir().join("schedules.json")
}

/// Scheduled alerts (fire a page at a clock time or T-minus the service).
/// Opaque JSON: the schema lives in the frontend, which is also what evaluates
/// the schedule — it's the half that knows the Planning Center service times.
#[tauri::command]
pub fn load_schedules() -> Result<serde_json::Value, String> {
    read_json_strict(&schedules_path(), "schedules.json")
}

#[tauri::command]
pub fn save_schedules(data: serde_json::Value) -> Result<(), String> {
    let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    write_json_atomic_backed_up(schedules_path(), json)
}

fn reports_path() -> PathBuf {
    config_dir().join("reports.json")
}

/// Saved service reports — append-only snapshots, deliberately kept in their
/// own file so nothing in the live tracking flow (Reset, a bucket switch, a
/// corrupt tracking.json) can take them with it.
#[tauri::command]
pub fn load_reports() -> Result<serde_json::Value, String> {
    read_json_strict(&reports_path(), "reports.json")
}

#[tauri::command]
pub fn save_reports(data: serde_json::Value) -> Result<(), String> {
    let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    write_json_atomic_backed_up(reports_path(), json)
}

fn default_device_name() -> String {
    hostname().unwrap_or_else(|| "ProDeck".into())
}

fn hostname() -> Option<String> {
    // HOSTNAME is a POSIX shell-ism; Windows sets COMPUTERNAME. Without the
    // second name every Windows machine fell through to spawning hostname.exe.
    std::env::var("HOSTNAME")
        .ok()
        .or_else(|| std::env::var("COMPUTERNAME").ok())
        .filter(|h| !h.trim().is_empty())
        .or_else(|| {
            crate::diag::command("hostname")
                .output()
                .ok()
                .and_then(|o| String::from_utf8(o.stdout).ok())
                .map(|s| s.trim().to_string())
        })
        .filter(|h| !h.trim().is_empty())
}

/// Look for a whisper.cpp CLI binary in common locations so captions work
/// out of the box when the user has whisper.cpp installed.
fn detect_whisper_bin() -> Option<String> {
    let candidates = [
        "/opt/homebrew/bin/whisper-cli",
        "/usr/local/bin/whisper-cli",
        "/opt/homebrew/bin/whisper-cpp",
        "/usr/local/bin/whisper-cpp",
        "/opt/homebrew/bin/whisper",
        "/usr/local/bin/whisper",
    ];
    candidates
        .iter()
        .find(|p| std::path::Path::new(p).exists())
        .map(|p| p.to_string())
}

/// Find a whisper model in ProDeck's own data dir first (models/), then the
/// Homebrew share. No other app bundle is consulted — ProDeck stands alone.
pub(crate) fn detect_whisper_model() -> Option<String> {
    // Best first: large-v3-turbo hears sung lyrics over a band far better
    // than the small models and, with a trimmed audio context, runs a 4 s
    // window in about a second on an M1.
    for name in ["ggml-large-v3-turbo-q5_0.bin", "ggml-large-v3-turbo.bin", "ggml-small.en-q5_1.bin", "ggml-small.en.bin", "ggml-base.en.bin"] {
        if let Some(own) = dirs::data_dir().map(|d| d.join("ProDeck/models").join(name)) {
            if own.exists() {
                return own.to_str().map(|s| s.to_string());
            }
        }
    }
    let candidates = ["/opt/homebrew/share/whisper-cpp/ggml-base.en.bin"];
    candidates
        .iter()
        .find(|p| std::path::Path::new(p).exists())
        .map(|p| p.to_string())
}

/// Load settings, refusing to quietly become a factory-fresh install.
///
/// This used to be `from_str(&s).unwrap_or_default()`. settings.json is the
/// most irreplaceable file in the app — ProPresenter and console hosts, PCO
/// credentials, all three gateway passwords, the edge and tap tokens — and it
/// was the ONLY one with neither a strict read nor a backup, while tracking,
/// reports and schedules had both.
///
/// One bad character (a hand-edit, a torn write) therefore booted the booth
/// looking brand new. The operator would re-enter the two things they noticed
/// and press Save, and because `update_settings` writes the whole struct, that
/// destroyed everything else permanently. Note that the container-level
/// `#[serde(default)]` does NOT make individual fields tolerant: one field of
/// the wrong type drops the entire struct to Default.
///
/// So: on a parse failure, keep the unreadable file for forensics and fall back
/// to the rolling backup before ever considering defaults.
pub fn load() -> Settings {
    let path = config_path();
    let raw = match std::fs::read_to_string(&path) {
        Ok(s) => s,
        // Genuinely absent = genuinely a new install.
        Err(_) => return Settings::default(),
    };
    match serde_json::from_str(&raw) {
        Ok(s) => s,
        Err(e) => {
            crate::diag::log(format!("[settings] {} could not be parsed: {e}", path.display()));
            let kept = path.with_extension(format!("corrupt-{}.json", crate::identity::now_ms()));
            let _ = std::fs::write(&kept, &raw);
            crate::diag::log(format!("[settings] kept a copy at {}", kept.display()));
            let bak = path.with_extension("bak.json");
            let recovered: Option<Settings> = std::fs::read_to_string(&bak)
                .ok()
                .and_then(|b| serde_json::from_str(&b).ok());
            match recovered {
                Some(s) => {
                    crate::diag::log("[settings] recovered from the previous save".to_string());
                    s
                }
                None => {
                    crate::diag::log("[settings] no usable backup — starting from defaults".to_string());
                    Settings::default()
                }
            }
        }
    }
}

pub fn save(settings: &Settings) -> Result<(), String> {
    // Every settings change passes through here, from the booth and from
    // browsers alike, so this is where the ProPresenter guard learns of it.
    crate::propresenter::set_view_only(settings.pp_view_only);
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    // Backed up, like every other irreplaceable file.
    write_json_atomic_backed_up(config_path(), json)
}

#[tauri::command]
pub fn get_settings(state: tauri::State<'_, SettingsState>) -> Settings {
    state.lock().unwrap_or_else(|p| p.into_inner()).clone()
}

#[tauri::command]
pub fn update_settings(
    settings: Settings,
    state: tauri::State<'_, SettingsState>,
) -> Result<(), String> {
    let to_save = {
        let mut s = state.lock().unwrap_or_else(|p| p.into_inner());
        let mut settings = settings;
        // The secure local address is written by the booth itself
        // (localhttps.rs) while the Settings page is open: a save from a form
        // loaded earlier must not put back a stale claim or address.
        settings.local_name = s.local_name.clone();
        settings.local_secret = s.local_secret.clone();
        settings.local_url = s.local_url.clone();
        // Chosen in the Secure local address card, which saves it itself.
        settings.local_ip = s.local_ip.clone();
        // Same for the crew address's claim, which the booth writes itself.
        settings.crew_name = s.crew_name.clone();
        settings.crew_secret = s.crew_secret.clone();
        settings.crew_url = s.crew_url.clone();
        *s = settings;
        s.clone()
    };
    crate::crashreport::set_enabled(to_save.crash_reports);
    save(&to_save)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmpdir(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("prodeck-test-{tag}-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&p);
        p
    }

    // The bug this guards: a corrupt file that read as "no data" let the store
    // start empty and autosave that emptiness over every past service.
    #[test]
    fn corrupt_file_errors_instead_of_reading_as_empty() {
        let dir = tmpdir("corrupt");
        let path = dir.join("tracking.json");
        std::fs::write(&path, r#"{"85286763::210196414":{"a":{"actual":12"#).unwrap();
        let out = read_json_strict(&path, "tracking.json");
        assert!(out.is_err(), "corrupt file must not read as valid data");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_file_is_not_an_error() {
        let dir = tmpdir("missing");
        let out = read_json_strict(&dir.join("nope.json"), "nope.json").unwrap();
        assert!(out.is_null(), "a fresh install must start clean, not fail");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn valid_file_round_trips() {
        let dir = tmpdir("valid");
        let path = dir.join("tracking.json");
        write_json_atomic_backed_up(path.clone(), r#"{"k":{"item":{"actual":5}}}"#.into()).unwrap();
        let out = read_json_strict(&path, "tracking.json").unwrap();
        assert_eq!(out["k"]["item"]["actual"], 5);
        let _ = std::fs::remove_dir_all(&dir);
    }

    // The backup must never be overwritten by an unparseable current file —
    // that would destroy the only good copy at the moment it's needed.
    #[test]
    fn backup_is_kept_and_never_holds_corrupt_data() {
        let dir = tmpdir("backup");
        let path = dir.join("tracking.json");
        let bak = path.with_extension("bak.json");

        write_json_atomic_backed_up(path.clone(), r#"{"good":1}"#.into()).unwrap();
        // Corrupt the live file, then write again. The backup refresh is
        // time-gated, but even when it does run it must reject this content.
        std::fs::write(&path, "{{{ not json").unwrap();
        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(3600);
        filetime_set(&bak, old);
        write_json_atomic_backed_up(path.clone(), r#"{"good":2}"#.into()).unwrap();

        if bak.exists() {
            let b = std::fs::read_to_string(&bak).unwrap();
            assert!(
                serde_json::from_str::<serde_json::Value>(&b).is_ok(),
                "backup must always be parseable, got: {b}"
            );
        }
        assert_eq!(
            read_json_strict(&path, "t").unwrap()["good"],
            2,
            "the new write must have landed"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    // Age the backup so the time gate opens, without pulling in a crate. This
    // used to shell out to `touch -t` with a timestamp formatted by `date -r`,
    // which is a BSD flag on a program Windows does not have — the whole test
    // panicked there rather than testing anything. std does it directly.
    fn filetime_set(path: &PathBuf, when: std::time::SystemTime) {
        let Ok(f) = std::fs::OpenOptions::new().write(true).open(path) else {
            return;
        };
        let _ = f.set_times(std::fs::FileTimes::new().set_accessed(when).set_modified(when));
    }
}

/// Toggle one checklist item, booth-side.
///
/// Phones must never write whole data files (that's why `save_checklists` is
/// refused over the gateway — every browser holding its own copy meant
/// last-writer-wins clobbering). But a volunteer ticking their own list is a
/// legitimate, tiny mutation, so it gets a targeted command: the booth reads,
/// flips exactly one item, and writes. Returns the new state of that item.
#[tauri::command]
pub fn checklist_toggle(list_id: String, item_id: String) -> Result<bool, String> {
    let mut data = read_json_strict(&checklists_path(), "checklists.json")?;
    let lists = data
        .as_array_mut()
        .ok_or("checklists.json is not a list")?;
    let list = lists
        .iter_mut()
        .find(|l| l.get("id").and_then(|v| v.as_str()) == Some(list_id.as_str()))
        .ok_or("that checklist no longer exists")?;
    let items = list
        .get_mut("items")
        .and_then(|v| v.as_array_mut())
        .ok_or("that checklist has no items")?;
    let item = items
        .iter_mut()
        .find(|i| i.get("id").and_then(|v| v.as_str()) == Some(item_id.as_str()))
        .ok_or("that item no longer exists")?;
    // Section headers are labels, not steps. The phone hides their checkbox,
    // but that guard runs against the device's own copy — a phone holding a
    // stale list could still ask. The booth owns the truth, so it refuses here.
    if item.get("header").and_then(|v| v.as_bool()).unwrap_or(false) {
        return Err("that line is a section header, not a step".into());
    }
    let now = !item.get("done").and_then(|v| v.as_bool()).unwrap_or(false);
    item["done"] = serde_json::Value::Bool(now);
    let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    write_json_atomic_backed_up(checklists_path(), json)?;
    Ok(now)
}

/// Set one checklist item done or not done, booth-side: a tick a phone made
/// through the crew address while the booth was off (crewcloud.rs). A set,
/// not a flip, so applying it twice can't undo it. Ok(false) when the list or
/// item is gone, or the line is a header: nothing to apply, and nothing to
/// retry either.
pub fn checklist_set(list_id: &str, item_id: &str, done: bool) -> Result<bool, String> {
    let mut data = read_json_strict(&checklists_path(), "checklists.json")?;
    let Some(lists) = data.as_array_mut() else { return Ok(false) };
    let Some(item) = lists
        .iter_mut()
        .find(|l| l.get("id").and_then(|v| v.as_str()) == Some(list_id))
        .and_then(|l| l.get_mut("items"))
        .and_then(|v| v.as_array_mut())
        .and_then(|items| items.iter_mut().find(|i| i.get("id").and_then(|v| v.as_str()) == Some(item_id)))
    else {
        return Ok(false);
    };
    if item.get("header").and_then(|v| v.as_bool()).unwrap_or(false) {
        return Ok(false);
    }
    if item.get("done").and_then(|v| v.as_bool()).unwrap_or(false) == done {
        return Ok(true);
    }
    item["done"] = serde_json::Value::Bool(done);
    let json = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    write_json_atomic_backed_up(checklists_path(), json)?;
    Ok(true)
}

#[cfg(test)]
mod dump_defaults {
    /// Writes the default settings as JSON for the browser demo/screenshot
    /// mode (src/lib/demoSettingsDefaults.json), which has no backend to ask:
    /// cargo test --lib dump_defaults -- --ignored
    #[test]
    #[ignore]
    fn dump_defaults() {
        let v = serde_json::to_value(super::Settings::default()).unwrap();
        let out = concat!(env!("CARGO_MANIFEST_DIR"), "/../src/lib/demoSettingsDefaults.json");
        std::fs::write(out, serde_json::to_string_pretty(&v).unwrap()).unwrap();
    }
}
