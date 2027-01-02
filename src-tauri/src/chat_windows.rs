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

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowOwnership {
    revision: u64,
    owners: HashMap<String, String>,
    notice_owners: HashMap<String, String>,
}

#[derive(Default)]
struct ChatOwners {
    /// Chats currently displayed in a window (primary or split pane).
    active: HashMap<String, String>,
    /// Most recent live window that owned each chat, so background notices stay in that window after switching chats.
    notices: HashMap<String, String>,
}

impl ChatOwners {
    fn claim(
        &mut self,
        window: &str,
        chat_id: &str,
        should_claim: bool,
        is_active_window: impl Fn(&str) -> bool,
    ) -> ClaimOutcome {
        let mut changed = false;
        if let Some(owner) = self.active.get(chat_id).filter(|owner| owner.as_str() != window) {
            if is_active_window(owner) {
                return ClaimOutcome::OwnedBy(owner.clone());
            }
            self.active.remove(chat_id);
            changed = true;
        }
        if should_claim {
            if self.active.insert(chat_id.to_owned(), window.to_owned()).as_deref() != Some(window) {
                changed = true;
            }
            if self.notices.insert(chat_id.to_owned(), window.to_owned()).as_deref() != Some(window) {
                changed = true;
            }
        }
        ClaimOutcome::Free { changed }
    }

    fn reserve_for_new_window(
        &mut self,
        caller: &str,
        new_window: &str,
        chat_id: &str,
        is_active_window: impl Fn(&str) -> bool,
    ) -> Result<(Option<String>, Option<String>), String> {
        if let Some(owner) = self.active.get(chat_id).filter(|owner| owner.as_str() != caller) {
            if is_active_window(owner) {
                return Err(owner.clone());
            }
        }
        let previous_active = self.active.insert(chat_id.to_owned(), new_window.to_owned());
        let previous_notice = self.notices.insert(chat_id.to_owned(), new_window.to_owned());
        Ok((previous_active, previous_notice))
    }

    fn restore_reservation(
        &mut self,
        new_window: &str,
        chat_id: &str,
        previous_active: Option<String>,
        previous_notice: Option<String>,
    ) {
        if self.active.get(chat_id).map(String::as_str) == Some(new_window) {
            if let Some(previous) = previous_active {
                self.active.insert(chat_id.to_owned(), previous);
            } else {
                self.active.remove(chat_id);
            }
        }
        if self.notices.get(chat_id).map(String::as_str) == Some(new_window) {
            if let Some(previous) = previous_notice {
                self.notices.insert(chat_id.to_owned(), previous);
            } else {
                self.notices.remove(chat_id);
            }
        }
    }

    fn sync_window(
        &mut self,
        window: &str,
        chat_ids: &[String],
        is_active_window: impl Fn(&str) -> bool,
    ) -> (Vec<String>, bool) {
        let keep: HashSet<&str> = chat_ids.iter().map(String::as_str).collect();
        let before = self.active.len();
        self.active.retain(|id, owner| owner != window || keep.contains(id.as_str()));
        let mut changed = self.active.len() != before;
        let mut conflicts = Vec::new();
        for chat_id in chat_ids {
            match self.active.get(chat_id).map(String::as_str) {
                Some(owner) if owner == window => {
                    if self.notices.get(chat_id).map(String::as_str) != Some(window) {
                        self.notices.insert(chat_id.clone(), window.to_owned());
                        changed = true;
                    }
                }
                Some(owner) if is_active_window(owner) => conflicts.push(chat_id.clone()),
                _ => {
                    self.active.insert(chat_id.clone(), window.to_owned());
                    self.notices.insert(chat_id.clone(), window.to_owned());
                    changed = true;
                }
            }
        }
        (conflicts, changed)
    }

    fn release_active_window(&mut self, window: &str) -> bool {
        let before = self.active.len();
        self.active.retain(|_, owner| owner != window);
        self.active.len() != before
    }

    fn release_window(&mut self, window: &str) -> bool {
        let active_changed = self.release_active_window(window);
        let before = self.notices.len();
        self.notices.retain(|_, owner| owner != window);
        active_changed || self.notices.len() != before
    }

    fn prune(
        &mut self,
        is_active_window: impl Fn(&str) -> bool,
        is_live_window: impl Fn(&str) -> bool,
    ) -> bool {
        let active_before = self.active.len();
        self.active.retain(|_, owner| is_active_window(owner));
        let notices_before = self.notices.len();
        self.notices.retain(|_, owner| is_live_window(owner));
        self.active.len() != active_before || self.notices.len() != notices_before
    }

    fn snapshot(
        &self,
        revision: u64,
        is_active_window: impl Fn(&str) -> bool,
        is_live_window: impl Fn(&str) -> bool,
    ) -> WindowOwnership {
        WindowOwnership {
            revision,
            owners: self
                .active
                .iter()
                .filter(|(_, owner)| is_active_window(owner))
                .map(|(chat_id, owner)| (chat_id.clone(), owner.clone()))
                .collect(),
            notice_owners: self
                .notices
                .iter()
                .filter(|(_, owner)| is_live_window(owner))
                .map(|(chat_id, owner)| (chat_id.clone(), owner.clone()))
                .collect(),
        }
    }
}

#[derive(Default)]
struct WindowRegistry {
    handoffs: HashMap<String, Handoff>,
    owners: ChatOwners,
    /// Tracked in memory so async commands never call `is_visible()` (which blocks on the main thread) under this lock.
    main_hidden: bool,
    revision: u64,
}

impl WindowRegistry {
    fn is_active_window(&self, app: &AppHandle, label: &str) -> bool {
        if label == MAIN {
            return !self.main_hidden && app.get_window(MAIN).is_some();
        }
        app.get_window(label).is_some() || self.handoffs.contains_key(label)
    }

    fn bump_and_snapshot(&mut self, app: &AppHandle) -> WindowOwnership {
        self.revision += 1;
        self.snapshot(app)
    }

    fn snapshot(&self, app: &AppHandle) -> WindowOwnership {
        let main_hidden = self.main_hidden;
        let handoffs = &self.handoffs;
        self.owners.snapshot(
            self.revision,
            |owner| {
                if owner == MAIN {
                    !main_hidden && app.get_window(MAIN).is_some()
                } else {
                    app.get_window(owner).is_some() || handoffs.contains_key(owner)
                }
            },
            |owner| app.get_window(owner).is_some() || handoffs.contains_key(owner),
        )
    }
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

#[derive(Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MainRequest {
    select: String,
    request_id: Option<String>,
}

fn chat_label(window_id: &str) -> Result<String, String> {
    Ok(format!("{PREFIX}{}", session_key(window_id)?))
}

fn chat_of(label: &str) -> Option<&str> {
    label.strip_prefix(PREFIX)
}

fn broadcast_owners(app: &AppHandle, snapshot: WindowOwnership) {
    let _ = app.emit_to(tauri::EventTarget::any(), "chat-windows-changed", snapshot);
}

// Look windows up as plain windows: a window holding browser previews is no longer a single-webview window.
fn reveal(window: &Window) {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
}

fn reveal_main(app: &AppHandle) {
    if let Ok(mut registry) = app.state::<ChatWindows>().0.lock() {
        registry.main_hidden = false;
    }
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
    let previous = {
        let mut registry = windows.0.lock().map_err(|_| "Chat windows are unavailable.")?;
        let main_hidden = registry.main_hidden;
        let WindowRegistry { handoffs, owners, .. } = &mut *registry;
        let previous = if let Some(ref id) = chat_id {
            match owners.reserve_for_new_window(window.label(), &label, id, |owner| {
                if owner == MAIN {
                    !main_hidden && app.get_window(MAIN).is_some()
                } else {
                    app.get_window(owner).is_some() || handoffs.contains_key(owner)
                }
            }) {
                Ok(previous) => previous,
                Err(owner_label) => {
                    let target = app.get_window(&owner_label);
                    let select = id.clone();
                    drop(registry);
                    if let Some(owner) = target {
                        reveal(&owner);
                        let _ = app.emit_to(owner.label(), "chat-window-request", MainRequest { select, request_id: None });
                    }
                    return Ok(());
                }
            }
        } else {
            (None, None)
        };
        handoffs.insert(label.clone(), Handoff { started_at, state });
        previous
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
        let snapshot = windows.0.lock().ok().and_then(|mut registry| {
            registry.handoffs.remove(&label);
            if let Some(ref id) = chat_id {
                registry.owners.restore_reservation(&label, id, previous.0, previous.1);
                return Some(registry.bump_and_snapshot(&app));
            }
            None
        });
        if let Some(snapshot) = snapshot {
            broadcast_owners(&app, snapshot);
        }
        return Err(error.to_string());
    }
    if chat_id.is_some() {
        let snapshot = windows
            .0
            .lock()
            .ok()
            .map(|mut registry| registry.bump_and_snapshot(&app));
        if let Some(snapshot) = snapshot {
            broadcast_owners(&app, snapshot);
        }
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

/// Current active and notice ownership maps across all workspace windows.
#[tauri::command]
pub fn chat_windows(app: AppHandle, windows: State<'_, ChatWindows>) -> Result<WindowOwnership, String> {
    let mut registry = windows.0.lock().map_err(|_| "Chat windows are unavailable.")?;
    let main_hidden = registry.main_hidden;
    let WindowRegistry { handoffs, owners, .. } = &mut *registry;
    let changed = owners.prune(
        |owner| {
            if owner == MAIN {
                !main_hidden && app.get_window(MAIN).is_some()
            } else {
                app.get_window(owner).is_some() || handoffs.contains_key(owner)
            }
        },
        |owner| app.get_window(owner).is_some() || handoffs.contains_key(owner),
    );
    if changed {
        registry.revision += 1;
    }
    Ok(registry.snapshot(&app))
}

/// Focuses the owning window, or reserves the chat for the caller when opening it.
#[tauri::command]
pub fn focus_chat_window(
    app: AppHandle,
    window: Window,
    windows: State<'_, ChatWindows>,
    chat_id: String,
    claim: Option<bool>,
    request: Option<MainRequest>,
) -> Result<bool, String> {
    let (owned_by, snapshot) = {
        let mut registry = windows.0.lock().map_err(|_| "Chat windows are unavailable.")?;
        let main_hidden = registry.main_hidden;
        let WindowRegistry { handoffs, owners, .. } = &mut *registry;
        match owners.claim(window.label(), &chat_id, claim == Some(true), |owner| {
            if owner == MAIN {
                !main_hidden && app.get_window(MAIN).is_some()
            } else {
                app.get_window(owner).is_some() || handoffs.contains_key(owner)
            }
        }) {
            ClaimOutcome::OwnedBy(owner_label) => (Some(owner_label), None),
            ClaimOutcome::Free { changed } => (None, changed.then(|| registry.bump_and_snapshot(&app))),
        }
    };
    if let Some(owner_label) = owned_by {
        if let Some(owner) = app.get_window(&owner_label) {
            reveal(&owner);
            let message = request.unwrap_or(MainRequest { select: chat_id, request_id: None });
            let _ = app.emit_to(owner.label(), "chat-window-request", message);
        }
        return Ok(true);
    }
    if request.is_some() {
        if window.label() == MAIN {
            reveal_main(&app);
        } else {
            reveal(&window);
        }
    }
    if let Some(snapshot) = snapshot {
        broadcast_owners(&app, snapshot);
    }
    Ok(false)
}

/// Replaces the calling window's active chats with `chat_ids` and returns any IDs owned elsewhere.
#[tauri::command]
pub fn sync_window_chats(
    app: AppHandle,
    window: Window,
    windows: State<'_, ChatWindows>,
    chat_ids: Vec<String>,
) -> Result<Vec<String>, String> {
    let (conflicts, snapshot) = {
        let mut registry = windows.0.lock().map_err(|_| "Chat windows are unavailable.")?;
        // A hidden main window stays alive only for saves and must not hold onto active chat claims.
        if window.label() == MAIN && !registry.is_active_window(&app, MAIN) {
            let changed = registry.owners.release_active_window(MAIN);
            let snapshot = changed.then(|| registry.bump_and_snapshot(&app));
            (Vec::new(), snapshot)
        } else {
            let main_hidden = registry.main_hidden;
            let WindowRegistry { handoffs, owners, .. } = &mut *registry;
            let (conflicts, changed) = owners.sync_window(window.label(), &chat_ids, |owner| {
                if owner == MAIN {
                    !main_hidden && app.get_window(MAIN).is_some()
                } else {
                    app.get_window(owner).is_some() || handoffs.contains_key(owner)
                }
            });
            let snapshot = changed.then(|| registry.bump_and_snapshot(&app));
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
        WindowEvent::Focused(true) if window.label() == MAIN => {
            if let Ok(mut registry) = app.state::<ChatWindows>().0.lock() {
                registry.main_hidden = false;
            }
        }
        // Detached chats still need the main renderer to save their changes.
        WindowEvent::CloseRequested { api, .. }
            if window.label() == MAIN && app.windows().keys().any(|label| chat_of(label).is_some()) => {
                api.prevent_close();
                let _ = window.hide();
                let snapshot = app.state::<ChatWindows>().0.lock().ok().and_then(|mut registry| {
                    registry.main_hidden = true;
                    registry
                        .owners
                        .release_active_window(MAIN)
                        .then(|| registry.bump_and_snapshot(app))
                });
                if let Some(snapshot) = snapshot {
                    broadcast_owners(app, snapshot);
                }
        }
        // Closing a chat window, by any route, releases every chat and background notice it held.
        WindowEvent::Destroyed => {
            let (snapshot, should_reveal_main) = app
                .state::<ChatWindows>()
                .0
                .lock()
                .ok()
                .map(|mut registry| {
                    registry.handoffs.remove(window.label());
                    let snapshot = registry
                        .owners
                        .release_window(window.label())
                        .then(|| registry.bump_and_snapshot(app));
                    let reveal = chat_of(window.label()).is_some()
                        && registry.main_hidden
                        && !app
                            .windows()
                            .keys()
                            .any(|label| label != window.label() && chat_of(label).is_some());
                    (snapshot, reveal)
                })
                .unwrap_or((None, false));
            if let Some(snapshot) = snapshot {
                broadcast_owners(app, snapshot);
            }
            if should_reveal_main {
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
        let snap = owners.snapshot(1, active_all, active_all);
        assert_eq!(snap.revision, 1);
        assert_eq!(snap.owners.get("chat-1").map(String::as_str), Some("main"));
        assert_eq!(snap.owners.get("chat-2").map(String::as_str), Some("chat-w2"));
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
            owners
                .snapshot(1, main_hidden, active_all)
                .owners
                .get("chat-1")
                .map(String::as_str),
            Some("chat-w2")
        );
    }

    #[test]
    fn moving_chat_transfers_ownership_and_allows_moving_again_after_release() {
        let mut owners = ChatOwners::default();
        owners.claim("main", "chat-1", true, active_all);
        assert_eq!(
            owners.reserve_for_new_window("main", "chat-win1", "chat-1", active_all),
            Ok((Some("main".into()), Some("main".into())))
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
            Ok((Some("main".into()), Some("main".into())))
        );
        assert_eq!(
            owners
                .snapshot(1, active_all, active_all)
                .owners
                .get("chat-1")
                .map(String::as_str),
            Some("chat-win2")
        );
    }

    #[test]
    fn switching_chat_keeps_notice_ownership_until_another_window_claims_or_closes() {
        let mut owners = ChatOwners::default();
        owners.claim("chat-w2", "chat-a", true, active_all);
        // Switching to chat-b releases active ownership of chat-a, but keeps its background notices in chat-w2.
        owners.sync_window("chat-w2", &["chat-b".into()], active_all);
        let snap = owners.snapshot(1, active_all, active_all);
        assert!(!snap.owners.contains_key("chat-a"));
        assert_eq!(snap.notice_owners.get("chat-a").map(String::as_str), Some("chat-w2"));

        // Opening chat-a in main transfers notice ownership to main so notices don't duplicate.
        assert_eq!(
            owners.claim("main", "chat-a", true, active_all),
            ClaimOutcome::Free { changed: true }
        );
        let snap = owners.snapshot(2, active_all, active_all);
        assert_eq!(snap.notice_owners.get("chat-a").map(String::as_str), Some("main"));

        // Closing chat-w2 releases its notice ownership so main can fall back to showing any remaining notices.
        assert!(owners.release_window("chat-w2"));
        let snap = owners.snapshot(3, active_all, active_all);
        assert!(!snap.notice_owners.contains_key("chat-b"));
    }
}
