mod ahmap;
mod audio;
mod avantis;
mod lighting;
mod lighting_net;
mod beat;
mod rig;
mod speech;
mod streamrep;
mod multitrack;
mod playback;
mod avshow;
mod dante;
mod backup;
mod diag;
mod keepalive;
mod lan;
mod localhttps;
mod chat;
mod checkin;
mod chop;
mod music;
mod crashreport;
mod discovery;
mod crewcloud;
mod edge;
mod identity;
mod intercom;
mod ga4;
mod gemini;
mod follow;
mod assist;
mod midi;
mod midisync;
mod netmidi;
mod ndi;
mod obs;
mod openlp;
mod vista;
mod atem;
mod tv;
mod osc;
mod pages;
mod posfiles;
mod pco;
mod pcoauth;
mod push;
mod propresenter;
mod relay;
mod settings;
mod tap;
mod transcription;
mod web;
mod wing;
mod x32;
mod yamaha;

use std::sync::{Arc, Mutex};
use tauri::Manager;
use tokio::sync::Mutex as AsyncMutex;

/// Write a printable HTML document to a temp file and open it in the default
/// browser, where printing and save-as-PDF work reliably. The in-app WebView's
/// window.print() is unreliable on macOS, so the Report page hands its rendered
/// HTML here instead.
#[tauri::command]
fn open_print_html(html: String, app: tauri::AppHandle) -> Result<(), String> {
    let mut path = std::env::temp_dir();
    path.push("prodeck-report.html");
    std::fs::write(&path, html.as_bytes()).map_err(|e| e.to_string())?;
    // Was `Command::new("open")`, which exists only on macOS — printing a
    // report just raised an error toast anywhere else. The opener plugin picks
    // the right mechanism per platform and is already loaded.
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_path(path.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| e.to_string())
}

/// Bring the freshly installed bundle up after an in-app update, then exit.
///
/// Tauri's stock restart() exec()s the new binary as a child of the old
/// process and calls exit(0). That is fine for an app someone double-clicked.
/// It is fatal for an app launchd is keeping alive: the child lands in the
/// job's process group, and when the parent exits launchd tears the whole
/// group down (no AbandonProcessGroup) and, seeing exit 0 with
/// SuccessfulExit=false, does not restart it. Measured on the first update
/// this channel ever installed (2026-09-23): perfect bundle swap, kernel
/// logged the new binary's exec, launchd marked the job inactive 12ms later,
/// nothing left running. The "adhoc signed" AMFI line in that log is
/// informational — a plain exec of the same binary works.
///
/// So, two paths:
///  * Under launchd (the watchdog plist sets PRODECK_LAUNCHD=1): exit
///    non-zero. KeepAlive restarts the job, which starts the NEW bundle,
///    still managed. No child, no process-group race.
///  * Anywhere else on macOS: hand the launch to LaunchServices with
///    `open -n`, exactly what a double-click does. The new copy is its own
///    process group, then we exit 0.
/// Other platforms return Err and the frontend falls back to Tauri's relaunch.
/// Not exposed over the web gateway.
#[tauri::command]
fn relaunch_after_update() -> Result<String, String> {
    use std::{thread, time::Duration};
    if std::env::var_os("PRODECK_LAUNCHD").is_some() {
        thread::spawn(|| {
            thread::sleep(Duration::from_millis(300));
            lighting::flush_port();
            std::process::exit(3);
        });
        return Ok("launchd".into());
    }
    #[cfg(target_os = "macos")]
    {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        // …/ProDeck.app/Contents/MacOS/prodeck → …/ProDeck.app
        let bundle = exe
            .parent().and_then(|p| p.parent()).and_then(|p| p.parent())
            .filter(|p| p.extension().map(|x| x == "app").unwrap_or(false))
            .ok_or_else(|| format!("not running from an .app bundle: {}", exe.display()))?
            .to_path_buf();
        std::process::Command::new("/usr/bin/open")
            .arg("-n")
            .arg(&bundle)
            .spawn()
            .map_err(|e| format!("open failed: {e}"))?;
        thread::spawn(|| {
            // Let LaunchServices start the new copy before this one goes away.
            thread::sleep(Duration::from_millis(1500));
            lighting::flush_port();
            std::process::exit(0);
        });
        return Ok("open".into());
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err("no special relaunch path on this platform".into())
    }
}

/// Release the single-instance socket so a relaunch can take over.
///
/// Only for the moment before `relaunch()` after an update. Calling it at any
/// other time simply lets a second copy start, which is the fault the plugin
/// exists to prevent — so it is not exposed over the web gateway.
#[tauri::command]
fn release_single_instance(app: tauri::AppHandle) {
    tauri_plugin_single_instance::destroy(&app);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let loaded_settings = settings::load();
    propresenter::set_view_only(loaded_settings.pp_view_only);
    // Crash reports first, so a panic anywhere after this is reported. Held
    // for the life of the app; dropping it flushes the queue on a clean exit.
    let _crash_reports = crashreport::init(loaded_settings.crash_reports);
    // Capture web-gateway autostart config before the settings value is moved.
    let web_autostart = if loaded_settings.web_enabled && !loaded_settings.web_password.is_empty() {
        Some(loaded_settings.web_port)
    } else {
        None
    };

    let context = tauri::generate_context!();
    // The updater plugin fails initialization (a panic before any window) when
    // tauri.conf.json has no `plugins.updater` block. Adopters who don't
    // publish updates may drop the block, so only register it when present.
    let has_updater = context.config().plugins.0.contains_key("updater");
    // Single-instance MUST be registered before every other plugin — that is
    // the plugin's own requirement, and it is also what makes the check cheap:
    // the second process decides it is redundant and exits before it has
    // opened a file, bound a port, or claimed an audio device.
    //
    // Why this exists. A booth ran two copies at once for half an hour: one
    // started by the watchdog LaunchAgent and one started by hand from the
    // Dock. Both polled Planning Center, both captured audio, both raced each
    // other writing the same JSON in the data directory — the cross-process
    // case that the in-process write lock in settings.rs cannot protect
    // against, and the data folder still carries `dashboards.json.damaged-*`
    // from an earlier round of exactly that. Only one of them held the web
    // gateway's port, so phones and kiosks saw the app as down while it was
    // plainly running on screen.
    //
    // The running copy wins and its window comes forward. That is also the
    // right answer for the way this happens in practice: someone clicks
    // ProDeck in the Dock, not realising it is already running headless under
    // the watchdog, and now gets the live window instead of a second app.
    // NOTE on the updater: Tauri's restart() spawns the new binary and then
    // calls exit(0) — it never runs the run-loop's Exit event, so this plugin's
    // socket is still bound when the child starts. The child finds a "running"
    // instance, hands off, and exits 0; then the parent exits 0; launchd sees a
    // clean exit and, by design, does not relaunch. Result: an update that
    // installed perfectly and left nothing running — which is exactly what the
    // first successful in-app update on this channel did. The frontend calls
    // `release_single_instance` right before relaunch() to close that window.
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            use tauri::Manager;
            if let Some(w) = app.get_webview_window("main") {
                // Unminimise first: show() on a minimised window leaves it in
                // the Dock, so the click appears to do nothing at all.
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init());
    if has_updater {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }
    builder
        .plugin(tauri_plugin_process::init())
        .manage(Arc::new(AsyncMutex::new(None::<propresenter::ProPresenterConnection>))
            as propresenter::ProPresenterState)
        .manage(Arc::new(AsyncMutex::new(ndi::NdiManager::new())) as ndi::NdiState)
        .manage(Arc::new(AsyncMutex::new(relay::RelayManager::new())) as relay::RelayState)
        .manage(Mutex::new(loaded_settings) as settings::SettingsState)
        .manage(keepalive::KeepAwake(Mutex::new(None)))
        .manage(obs::new_state())
        .manage(openlp::new_state())
        .manage(atem::new_state())
        .manage(Arc::new(audio::AudioInner::new()) as audio::AudioState)
        .manage(Arc::new(transcription::TranscriptionInner::new())
            as transcription::TranscriptionState)
        .manage(midi::MidiState::new())
        .manage(midi::MidiOutState::new())
        .manage(midi::KeySendState(std::sync::Mutex::new(serde_json::Value::Null)))
        .manage(follow::AutomixDeck(std::sync::Mutex::new(serde_json::Value::Null)))
        .manage(chop::ChopState(std::sync::Mutex::new(serde_json::Value::Null)))
        .manage(music::MusicHub::default())
        .manage(multitrack::RecState::default())
        .manage(playback::PlayState::default())
        .manage(dante::DanteState::default())
        .manage(Arc::new(osc::OscInner::new()) as osc::OscState)
        .manage(lighting::new_state())
        .manage(Arc::new(pco::PcoInner::new()) as pco::PcoState)
        .manage(Arc::new(web::WebInner::new()) as web::WebState)
        .manage(Arc::new(AsyncMutex::new(tap::TapInner::new())) as tap::TapState)
        .manage(Arc::new(chat::ChatInner::new()) as chat::ChatState)
        .manage(Arc::new(pages::PagesInner::new()) as pages::PagesState)
        .manage(Arc::new(push::PushInner::load()) as push::PushState)
        .manage(Arc::new(checkin::CheckinInner::load()) as checkin::CheckinState)
        .manage(Arc::new(posfiles::PosFilesInner::load()) as posfiles::PosFilesState)
        .manage(Arc::new(identity::IdentityInner::load()) as identity::IdentityState)
        .manage(Arc::new(Mutex::new(avantis::AvantisInner::default())) as avantis::AvantisState)
        .manage(ga4::new_state())
        .setup(move |app| {
            // ProDeck Lighting: mix and send DMX from launch, whatever the screens do.
            lighting::start(app.state::<lighting::LightingState>().inner().clone());
            // So a Planning Center token refresh that fails in the background
            // can tell the UI to ask for a reconnect, rather than leaving the
            // plan silently empty.
            pcoauth::init(app.handle().clone());

            // Walk-in music: reads Spotify or Music while one is chosen.
            music::start(app.handle().clone(), app.state::<music::MusicHub>().inner().clone());

            // Sleep guard (Settings → Reliability), on by default: a booth Mac
            // that dozes off takes everything in the room down with it.
            {
                let on = app.state::<settings::SettingsState>().lock().unwrap_or_else(|p| p.into_inner()).keep_awake;
                if on {
                    keepalive::set_keep_awake(&app.handle().clone(), true);
                }
            }
            // Watchdogs from before 0.9.133 started ProDeck in a way macOS
            // doesn't credit with Local Network access; bring them up to date.
            std::thread::spawn(|| {
                std::thread::sleep(std::time::Duration::from_secs(5));
                keepalive::upgrade_old_watchdog();
            });
            if let Some(port) = web_autostart {
                let state = app.state::<web::WebState>().inner().clone();
                web::start(app.handle().clone(), state, port);
            }
            tap::spawn_heartbeat(app.handle().clone());
            avantis::spawn_mirror(app.handle().clone());
            netmidi::spawn_keeper(app.handle().clone());
            speech::spawn(app.handle().clone());
            streamrep::spawn(app.handle().clone());
            avshow::spawn(app.handle().clone());
            dante::spawn(app.handle().clone());
            rig::spawn_always(app.handle().clone());
            avantis::spawn_watch_flush(app.handle().clone());
            obs::spawn_client(app.handle().clone());
            openlp::spawn_client(app.handle().clone());
            atem::spawn_client(app.handle().clone());
            x32::spawn_mirror(app.handle().clone());
            wing::spawn_mirror(app.handle().clone());
            yamaha::spawn_mirror(app.handle().clone());
            edge::spawn_edge_push(app.handle().clone());
            // Secure local address (claimed in Settings): keeps the name
            // pointed here and the certificate fresh.
            localhttps::spawn(app.handle().clone());
            // Crew address (<name>-crew.prodeck.live): the cloud copy and the
            // relay. On unless turned off in Settings, Crew & screens.
            crewcloud::spawn(app.handle().clone());
            ga4::spawn_ga4_poll(app.handle().clone());
            propresenter::spawn_lobby_auto(app.handle().clone());
            propresenter::spawn_announcement_poll(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // ProPresenter
            propresenter::pp_connect,
            propresenter::pp_disconnect,
            propresenter::pp_is_connected,
            propresenter::pp_get,
            propresenter::pp_put,
            propresenter::pp_delete,
            propresenter::pp_action,
            propresenter::pp_trigger_next,
            propresenter::pp_trigger_previous,
            propresenter::pp_clear_layer,
            propresenter::pp_trigger_macro,
            propresenter::pp_trigger_look,
            propresenter::pp_timer_op,
            propresenter::pp_set_stage_message,
            propresenter::pp_trigger_message,
            propresenter::pp_clear_message,
            propresenter::pp_create_message,
            propresenter::pp_clear_stage_message,
            propresenter::pp_thumbnail,
            propresenter::pp_playlist_thumbnail,
            open_print_html,
            // Discovery
            discovery::discover_services,
            // NDI
            ndi::ndi_discover_sources,
            ndi::ndi_start_receiver,
            ndi::ndi_stop_receiver,
            // Relay
            relay::relay_start_host,
            relay::relay_broadcast,
            relay::relay_connect_client,
            relay::relay_stop,
            relay::get_relay_status,
            // Settings
            settings::get_settings,
            settings::update_settings,
            settings::load_dashboards,
            settings::save_dashboards,
            settings::load_lighting,
            settings::save_lighting,
            lighting::lighting_set_patch,
            lighting::lighting_set_programmer,
            lighting::lighting_set_playback,
            lighting::lighting_remove_playback,
            lighting::lighting_set_master,
            lighting::lighting_go,
            lighting::lighting_set_scale,
            lighting::lighting_set_effects,
            lighting::lighting_state,
            lighting::lighting_ports,
            settings::load_pco_data,
            settings::save_pco_data,
            settings::load_tracking,
            settings::save_tracking,
            settings::load_reports,
            settings::save_reports,
            settings::load_schedules,
            settings::save_schedules,
            settings::load_checklists,
            settings::load_routing,
            settings::save_routing,
            settings::save_checklists,
            settings::load_soundcheck_layout,
            settings::save_soundcheck_layout,
            settings::checklist_toggle,
            // Planning Center
            pco::pco_get,
            pco::pco_attachment_open,
            pco::pco_chord_chart,
            pco::pco_test,
            pco::pco_start_sync,
            pco::pco_stop_sync,
            pco::pco_set_live_interval,
            pco::pco_live_action,
            pco::pco_live_controller,
            pcoauth::pco_oauth_begin,
            pcoauth::pco_oauth_status,
            pcoauth::pco_oauth_disconnect,
            lan::diag_local_network,
            lan::open_local_network_settings,
            avantis::avantis_reconnect,
            release_single_instance,
            relaunch_after_update,
            obs::obs_reconnect,
            openlp::openlp_reconnect,
            // Audio
            audio::list_audio_inputs,
            audio::default_audio_input,
            audio::audio_input_channels,
            audio::start_audio_capture,
            audio::stop_audio_capture,
            // Transcription
            transcription::transcription_status,
            transcription::inject_caption,
            transcription::start_transcription,
            transcription::transcription_set_prompt,
            follow::follow_complete,
            follow::follow_status,
            follow::follow_timing_load,
            follow::follow_timing_save,
            follow::follow_debug_log,
            streamrep::stream_reports_list,
            avshow::avantis_patch_get,
            dante::dante_snapshot,
            multitrack::multitrack_start,
            multitrack::multitrack_stop,
            multitrack::multitrack_marker,
            multitrack::multitrack_status,
            multitrack::multitrack_volumes,
            multitrack::multitrack_reveal,
            multitrack::multitrack_sessions,
            multitrack::multitrack_open,
            multitrack::multitrack_probe,
            playback::playback_session,
            playback::playback_outputs,
            playback::playback_start,
            playback::playback_stop,
            playback::playback_status,
            streamrep::stream_report_get,
            follow::automix_store_load,
            follow::automix_store_save,
            follow::automix_set_state,
            chop::chop_set_state,
            chop::chop_get_state,
            music::music_state,
            music::music_control,
            lan::lan_address,
            transcription::stop_transcription,
            // Gemini smart matching
            gemini::gemini_pick_slide,
            gemini::gemini_test,
            assist::assist_complete,
            assist::assist_status,
            assist::load_knowledge,
            assist::assist_log_tail,
            assist::assist_knowledge_dir,
            // MIDI
            midi::list_midi_inputs,
            midi::connect_midi,
            midi::disconnect_midi,
            midi::list_midi_outputs,
            midi::connect_midi_out,
            midi::disconnect_midi_out,
            midi::midi_send_key,
            midi::keysend_set_state,
            midi::keysend_state,
            midi::keysend_request,
            netmidi::netmidi_status,
            // OSC
            osc::start_osc,
            osc::stop_osc,
            osc::osc_send_key,
            // Web gateway (LAN browser access)
            web::web_start,
            web::crew_join_open,
            gemini::help_ask,
            identity::identity_set_perms,
            web::crew_join_state,
            web::web_stop,
            web::web_status,
            // TapLink (NFC destination sync). State/override/stats are also in
            // the web dispatch; mappings + link checks stay booth-only.
            // Team messaging
            chat::chat_send,
            chat::chat_history,
            chat::chat_clear_confidence,
            chat::chat_clear_screens,
            // Pages (priority channel + read receipts)
            pages::page_send,
            pages::page_ack,
            pages::page_rebuzz,
            pages::page_list,
            posfiles::posfile_list,
            posfiles::posfile_add,
            posfiles::posfile_remove,
            push::push_public_key,
            push::push_subscribe,
            push::push_unsubscribe,
            checkin::checkin_set,
            checkin::checkin_list,
            checkin::checkin_wan_ip,
            checkin::checkin_set_service,
            // Crew identity (booth-side management)
            identity::identity_list,
            identity::identity_roles,
            identity::invite_create,
            identity::invite_list,
            identity::invite_revoke,
            obs::obs_state,
            obs::obs_set_scene,
            openlp::openlp_state,
            openlp::openlp_action,
            openlp::openlp_go_item,
            openlp::openlp_go_slide,
            vista::vista_press,
            atem::atem_state,
            atem::atem_reconnect,
            atem::atem_cut,
            atem::atem_auto,
            atem::atem_set_preview,
            atem::atem_set_program,
            atem::atem_dsk_on_air,
            atem::atem_dsk_auto,
            atem::atem_dsk_tie,
            atem::atem_macro_run,
            atem::atem_macro_stop,
            atem::atem_macro_continue,
            atem::atem_ftb,
            tv::tv_pending,
            tv::tv_approve,
            tv::tv_screens,
            localhttps::local_https_status,
            localhttps::local_https_check,
            localhttps::local_https_claim,
            localhttps::local_https_retry,
            localhttps::local_https_set_ip,
            localhttps::local_https_release,
            crewcloud::crew_cloud_status,
            crewcloud::crew_cloud_set_plan,
            crewcloud::crew_cloud_retry,
            crewcloud::crew_cloud_rename,
            tv::tv_update,
            tv::tv_show,
            tv::tv_dismiss,
            avantis::avantis_state,
            ga4::ga4_state,
            avantis::avantis_set_mute,
            avantis::avantis_recall_scene,
            avantis::avantis_set_fader,
            avantis::avantis_set_name,
            identity::identity_approve,
            identity::identity_set_role,
            identity::identity_heal_pco,
            identity::identity_remove,
            identity::identity_update_profile,
            tap::tap_override,
            tap::tap_edge_state,
            tap::tap_mappings,
            tap::tap_save_mappings,
            tap::tap_stats,
            tap::tap_stats_range,
            tap::tap_check_links,
            tap::tap_test,
            diag::diag_bundle,
            diag::diag_open_issue,
            diag::diag_recent_log,
            diag::help_open,
            keepalive::keepalive_status,
            keepalive::keepalive_install,
            keepalive::keepalive_uninstall,
            keepalive::keepalive_relaunch,
            keepalive::keep_awake_set,
            backup::backup_export,
            backup::backup_import,
            lighting::lighting_set_quit,
            lighting::lighting_set_outputs,
            lighting::lighting_set_solo,
            lighting::lighting_export,
            lighting::lighting_copy_save,
            lighting::lighting_copies,
            lighting::lighting_copy_read,
            lighting::lighting_set_deck_state,
            lighting::lighting_lightkey_projects,
            lighting::lighting_read_lightkey,
        ])
        .build(context)
        .expect("error while running tauri application")
        .run(|app, event| {
            // Quitting lets go of the lights; the DMX box would otherwise
            // keep repeating the last frame for as long as it has power.
            if let tauri::RunEvent::Exit = event {
                lighting::release(&app.state::<lighting::LightingState>());
                // Quit by hand: the watchdog leaves ProDeck closed.
                keepalive::note_quit_by_hand();
            }
        });
}
