//! Workspace windows share one hub and one owner per chat.

use std::{
    collections::{HashMap, HashSet},
    sync::Mutex,
};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent};

use crate::session_key;

const PREFIX: &str = "chat-";
const MAIN: &str = "main";
const HANDOFF_LIMIT: usize = 8 * 1024 * 1024;

#[derive(Debug, PartialEq, Eq)]
enum ClaimOutcome {
    OwnedBy(String),
    Free { changed: bool },
}

#[derive(Default)]
struct ChatOwners(HashMap<String, String>);

impl ChatOwners {
    fn claim(
        &mut self,
        window: &str,
        chat_id: &str,
        should_claim: bool,
        is_active_window: impl Fn(&str) -> bool,
    ) -> ClaimOutcome {
        let mut changed = false;
        if let Some(owner) = self.0.get(chat_id).filter(|owner| owner.as_str() != window) {
            if is_active_window(owner) {
                return ClaimOutcome::OwnedBy(owner.clone());
            }
            self.0.remove(chat_id);
            changed = true;
        }
        if should_claim && self.0.insert(chat_id.to_owned(), window.to_owned()).as_deref() != Some(window) {
            changed = true;
        }
        ClaimOutcome::Free { changed }
    }

    fn reserve_for_new_window(
        &mut self,
        caller: &str,
        new_window: &str,
        chat_id: &str,
        is_active_window: impl Fn(&str) -> bool,
    ) -> Result<Option<String>, String> {
        if let Some(owner) = self.0.get(chat_id).filter(|owner| owner.as_str() != caller) {
            if is_active_window(owner) {
                return Err(owner.clone());
            }
        }
        Ok(self.0.insert(chat_id.to_owned(), new_window.to_owned()))
    }

    fn sync_window(
        &mut self,
        window: &str,
        chat_ids: &[String],
        is_active_window: impl Fn(&str) -> bool,
    ) -> (Vec<String>, bool) {
        let keep: HashSet<&str> = chat_ids.iter().map(String::as_str).collect();
        let before = self.0.len();
        self.0.retain(|id, owner| owner != window || keep.contains(id.as_str()));
        let mut changed = self.0.len() != before;
        let mut conflicts = Vec::new();
        for chat_id in chat_ids {
            match self.0.get(chat_id).map(String::as_str) {
                Some(owner) if owner == window => {}
                Some(owner) if is_active_window(owner) => conflicts.push(chat_id.clone()),
                _ => {
                    self.0.insert(chat_id.clone(), window.to_owned());
                    changed = true;
                }
            }
        }
        (conflicts, changed)
    }

    fn release_window(&mut self, window: &str) -> bool {
        let before = self.0.len();
        self.0.retain(|_, owner| owner != window);
        self.0.len() != before
    }

    fn prune(&mut self, is_active_window: impl Fn(&str) -> bool) -> bool {
        let before = self.0.len();
        self.0.retain(|_, owner| is_active_window(owner));
        self.0.len() != before
    }

    fn snapshot(&self, is_active_window: impl Fn(&str) -> bool) -> HashMap<String, String> {
        self.0
            .iter()
            .filter(|(_, owner)| is_active_window(owner))
            .map(|(chat_id, owner)| (chat_id.clone(), owner.clone()))
            .collect()
    }
}

#[derive(Default)]
struct WindowRegistry {
    handoffs: HashMap<String, Handoff>,
    owners: ChatOwners,
}

/// The state each open chat window started from, kept so a reload restores the same chat.
#[derive(Default)]
pub struct ChatWindows(Mutex<WindowRegistry>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Handoff {
    started_at: u64,
    state: String,
}

#[derive(Clone, Serialize)]
struct MainRequest {
    select: String,
}

fn chat_label(window_id: &str) -> Result<String, String> {
    Ok(format!("{PREFIX}{}", session_key(window_id)?))
}

fn chat_of(label: &str) -> Option<&str> {
    label.strip_prefix(PREFIX)
}

fn is_active_window(app: &AppHandle, handoffs: &HashMap<String, Handoff>, label: &str) -> bool {
    if label == MAIN {
        return app
            .get_window(MAIN)
            .is_some_and(|window| window.is_visible().unwrap_or(true) || window.is_minimized().unwrap_or(false));
    }
    app.get_window(label).is_some() || handoffs.contains_key(label)
}

fn broadcast_owners(app: &AppHandle, snapshot: HashMap<String, String>) {
    let _ = app.emit_to(tauri::EventTarget::any(), "chat-windows-changed", snapshot);
}

// Look windows up as plain windows: a window holding browser previews is no longer a single-webview window.
fn reveal(window: &Window) {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

fn reveal_main(app: &AppHandle) {
    if let Some(main) = app.get_window(MAIN) {
        reveal(&main);
    }
}

#[tauri::command]
pub async fn open_chat_window(
    app: AppHandle,
    window: Window,
    windows: State<'_, ChatWindows>,
    window_id: String,
    chat_id: Option<String>,
    title: String,
    started_at: u64,
    state: String,
) -> Result<(), String> {
    let label = chat_label(&window_id)?;
    if state.len() > HANDOFF_LIMIT {
        return Err("This workspace is too large to move to a new window.".into());
    }
    let (previous_owner, snapshot) = {
        let mut registry = windows.0.lock().map_err(|_| "Chat windows are unavailable.")?;
        let WindowRegistry { handoffs, owners } = &mut *registry;
        let previous = if let Some(ref id) = chat_id {
            match owners.reserve_for_new_window(window.label(), &label, id, |owner| {
                is_active_window(&app, handoffs, owner)
            }) {
                Ok(previous) => previous,
                Err(owner_label) => {
                    let target = app.get_window(&owner_label);
                    let select = id.clone();
                    drop(registry);
                    if let Some(owner) = target {
                        reveal(&owner);
                        let _ = app.emit_to(owner.label(), "chat-window-request", MainRequest { select });
                    }
                    return Ok(());
                }
            }
        } else {
            None
        };
        handoffs.insert(label.clone(), Handoff { started_at, state });
        let snapshot = chat_id.as_ref().map(|_| owners.snapshot(|owner| is_active_window(&app, handoffs, owner)));
        (previous, snapshot)
    };
    let title: String = title.chars().take(120).collect();
    let builder = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title(if title.trim().is_empty() { "Helios" } else { title.as_str() })
        .inner_size(1100.0, 800.0)
        .min_inner_size(560.0, 480.0)
        .disable_drag_drop_handler();
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true)
        .traffic_light_position(tauri::LogicalPosition::new(14.0, 22.0));
    if let Err(error) = builder.build() {
        if let Ok(mut registry) = windows.0.lock() {
            registry.handoffs.remove(&label);
            if let Some(id) = chat_id {
                if registry.owners.0.get(&id).map(String::as_str) == Some(label.as_str()) {
                    if let Some(previous) = previous_owner {
                        registry.owners.0.insert(id, previous);
                    } else {
                        registry.owners.0.remove(&id);
                    }
                }
            }
        }
        return Err(error.to_string());
    }
    if let Some(snapshot) = snapshot {
        broadcast_owners(&app, snapshot);
    }
    Ok(())
}

/// The workspace state and window start time the calling chat window opened with.
#[tauri::command]
pub fn chat_window_handoff(
    window: Window,
    windows: State<'_, ChatWindows>,
) -> Result<Handoff, String> {
    windows
        .0
        .lock()
        .map_err(|_| "Chat windows are unavailable.")?
        .handoffs
        .get(window.label())
        .cloned()
        .ok_or_else(|| "This chat window has no saved chat. Close it and move the chat again.".into())
}

/// Current map of chat ID to owning window label across all active workspace windows.
#[tauri::command]
pub fn chat_windows(app: AppHandle, windows: State<'_, ChatWindows>) -> Result<HashMap<String, String>, String> {
    let mut registry = windows.0.lock().map_err(|_| "Chat windows are unavailable.")?;
    let WindowRegistry { handoffs, owners } = &mut *registry;
    owners.prune(|owner| is_active_window(&app, handoffs, owner));
    Ok(owners.snapshot(|owner| is_active_window(&app, handoffs, owner)))
}

/// Focuses the owning window, or reserves the chat for the caller when opening it.
#[tauri::command]
pub fn focus_chat_window(
    app: AppHandle,
    window: Window,
    windows: State<'_, ChatWindows>,
    chat_id: String,
    claim: Option<bool>,
) -> Result<bool, String> {
    let (owned_by, snapshot) = {
        let mut registry = windows.0.lock().map_err(|_| "Chat windows are unavailable.")?;
        let WindowRegistry { handoffs, owners } = &mut *registry;
        match owners.claim(window.label(), &chat_id, claim == Some(true), |owner| {
            is_active_window(&app, handoffs, owner)
        }) {
            ClaimOutcome::OwnedBy(owner_label) => (Some(owner_label), None),
            ClaimOutcome::Free { changed } => (
                None,
                changed.then(|| owners.snapshot(|owner| is_active_window(&app, handoffs, owner))),
            ),
        }
    };
    if let Some(owner_label) = owned_by {
        if let Some(owner) = app.get_window(&owner_label) {
            reveal(&owner);
            let _ = app.emit_to(owner.label(), "chat-window-request", MainRequest { select: chat_id });
        }
        return Ok(true);
    }
    if let Some(snapshot) = snapshot {
        broadcast_owners(&app, snapshot);
    }
    Ok(false)
}

/// Replaces the calling window's owned chats with `chat_ids` and returns any IDs owned elsewhere.
#[tauri::command]
pub fn sync_window_chats(
    app: AppHandle,
    window: Window,
    windows: State<'_, ChatWindows>,
    chat_ids: Vec<String>,
) -> Result<Vec<String>, String> {
    let (conflicts, snapshot) = {
        let mut registry = windows.0.lock().map_err(|_| "Chat windows are unavailable.")?;
        let WindowRegistry { handoffs, owners } = &mut *registry;
        // A hidden main window stays alive only for saves and must not hold onto chats.
        if window.label() == MAIN && !is_active_window(&app, handoffs, MAIN) {
            let changed = owners.release_window(MAIN);
            let snapshot = changed.then(|| owners.snapshot(|owner| is_active_window(&app, handoffs, owner)));
            (Vec::new(), snapshot)
        } else {
            let (conflicts, changed) = owners.sync_window(window.label(), &chat_ids, |owner| {
                is_active_window(&app, handoffs, owner)
            });
            let snapshot = changed.then(|| owners.snapshot(|owner| is_active_window(&app, handoffs, owner)));
            (conflicts, snapshot)
        }
    };
    if let Some(snapshot) = snapshot {
        broadcast_owners(&app, snapshot);
    }
    Ok(conflicts)
}

/// Closes a chat window after the renderer saves its latest edits.
#[tauri::command]
pub fn return_chat_window(window: Window) -> Result<(), String> {
    chat_of(window.label()).ok_or("Only a secondary window can close this way.")?;
    window.destroy().map_err(|error| error.to_string())
}

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let app = window.app_handle();
    match event {
        // Detached chats still need the main renderer to save their changes.
        WindowEvent::CloseRequested { api, .. }
            if window.label() == MAIN && app.windows().keys().any(|label| chat_of(label).is_some()) => {
                api.prevent_close();
                let _ = window.hide();
                let snapshot = app.state::<ChatWindows>().0.lock().ok().and_then(|mut registry| {
                    let WindowRegistry { handoffs, owners } = &mut *registry;
                    owners
                        .release_window(MAIN)
                        .then(|| owners.snapshot(|owner| is_active_window(app, handoffs, owner)))
                });
                if let Some(snapshot) = snapshot {
                    broadcast_owners(app, snapshot);
                }
        }
        // Closing a chat window, by any route, releases every chat it held.
        WindowEvent::Destroyed => {
            let snapshot = app.state::<ChatWindows>().0.lock().ok().and_then(|mut registry| {
                let WindowRegistry { handoffs, owners } = &mut *registry;
                handoffs.remove(window.label());
                owners
                    .release_window(window.label())
                    .then(|| owners.snapshot(|owner| is_active_window(app, handoffs, owner)))
            });
            if let Some(snapshot) = snapshot {
                broadcast_owners(app, snapshot);
            }
            if chat_of(window.label()).is_none() {
                return;
            }
            if !app.windows().keys().any(|label| label != window.label() && chat_of(label).is_some())
                && app.get_window(MAIN).is_some_and(|main| !main.is_visible().unwrap_or(true))
            {
                reveal_main(app);
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn active_all(_: &str) -> bool {
        true
    }

    #[test]
    fn switching_chat_in_main_releases_previous_chat_for_other_window() {
        let mut owners = ChatOwners::default();
        assert_eq!(
            owners.claim("main", "chat-1", true, active_all),
            ClaimOutcome::Free { changed: true }
        );
        assert_eq!(
            owners.claim("main", "chat-2", true, active_all),
            ClaimOutcome::Free { changed: true }
        );
        let (conflicts, changed) = owners.sync_window("main", &["chat-2".into()], active_all);
        assert!(conflicts.is_empty());
        assert!(changed);

        // Secondary window must now be able to open chat-1 instead of focusing main.
        assert_eq!(
            owners.claim("chat-w2", "chat-1", true, active_all),
            ClaimOutcome::Free { changed: true }
        );
        // chat-2 is still currently open in main, so secondary window focuses main.
        assert_eq!(
            owners.claim("chat-w2", "chat-2", true, active_all),
            ClaimOutcome::OwnedBy("main".into())
        );
    }

    #[test]
    fn switching_chat_in_secondary_window_releases_previous_chat_for_main() {
        let mut owners = ChatOwners::default();
        owners.claim("chat-w2", "chat-a", true, active_all);
        owners.claim("chat-w2", "chat-b", true, active_all);
        owners.sync_window("chat-w2", &["chat-b".into()], active_all);

        assert_eq!(
            owners.claim("main", "chat-a", true, active_all),
            ClaimOutcome::Free { changed: true }
        );
        assert_eq!(
            owners.claim("main", "chat-b", true, active_all),
            ClaimOutcome::OwnedBy("chat-w2".into())
        );
    }

    #[test]
    fn split_view_holds_two_chats_and_closing_split_or_drafting_releases_them() {
        let mut owners = ChatOwners::default();
        let (conflicts, _) = owners.sync_window("main", &["chat-1".into(), "chat-2".into()], active_all);
        assert!(conflicts.is_empty());
        assert_eq!(
            owners.claim("chat-w2", "chat-1", true, active_all),
            ClaimOutcome::OwnedBy("main".into())
        );
        assert_eq!(
            owners.claim("chat-w2", "chat-2", true, active_all),
            ClaimOutcome::OwnedBy("main".into())
        );

        // Closing split releases chat-2 while keeping chat-1.
        owners.sync_window("main", &["chat-1".into()], active_all);
        assert_eq!(
            owners.claim("chat-w2", "chat-2", true, active_all),
            ClaimOutcome::Free { changed: true }
        );
        assert_eq!(
            owners.claim("chat-w2", "chat-1", true, active_all),
            ClaimOutcome::OwnedBy("main".into())
        );

        // Switching main to a new draft releases chat-1.
        owners.sync_window("main", &[], active_all);
        assert_eq!(
            owners.claim("chat-w2", "chat-1", true, active_all),
            ClaimOutcome::Free { changed: true }
        );
    }

    #[test]
    fn sync_window_reports_conflicts_without_stealing_from_active_owner() {
        let mut owners = ChatOwners::default();
        owners.sync_window("main", &["chat-1".into()], active_all);

        let (conflicts, changed) =
            owners.sync_window("chat-w2", &["chat-1".into(), "chat-2".into()], active_all);
        assert_eq!(conflicts, vec!["chat-1".to_string()]);
        assert!(changed);
        assert_eq!(
            owners.snapshot(active_all).get("chat-1").map(String::as_str),
            Some("main")
        );
        assert_eq!(
            owners.snapshot(active_all).get("chat-2").map(String::as_str),
            Some("chat-w2")
        );
    }

    #[test]
    fn inactive_or_hidden_owner_does_not_block_another_window() {
        let mut owners = ChatOwners::default();
        owners.claim("main", "chat-1", true, active_all);

        let main_hidden = |label: &str| label != "main";
        assert_eq!(
            owners.claim("chat-w2", "chat-1", true, main_hidden),
            ClaimOutcome::Free { changed: true }
        );
        assert_eq!(
            owners.snapshot(main_hidden).get("chat-1").map(String::as_str),
            Some("chat-w2")
        );
    }

    #[test]
    fn moving_chat_transfers_ownership_and_allows_moving_again_after_release() {
        let mut owners = ChatOwners::default();
        owners.claim("main", "chat-1", true, active_all);
        assert_eq!(
            owners.reserve_for_new_window("main", "chat-win1", "chat-1", active_all),
            Ok(Some("main".into()))
        );
        // Another window trying to move chat-1 while chat-win1 owns it focuses chat-win1.
        assert_eq!(
            owners.reserve_for_new_window("main", "chat-win2", "chat-1", active_all),
            Err("chat-win1".into())
        );
        // Once chat-win1 switches to chat-2, main can open chat-1 and move it to chat-win2.
        owners.sync_window("chat-win1", &["chat-2".into()], active_all);
        assert_eq!(
            owners.claim("main", "chat-1", true, active_all),
            ClaimOutcome::Free { changed: true }
        );
        assert_eq!(
            owners.reserve_for_new_window("main", "chat-win2", "chat-1", active_all),
            Ok(Some("main".into()))
        );
        assert_eq!(
            owners.snapshot(active_all).get("chat-1").map(String::as_str),
            Some("chat-win2")
        );
    }
}
