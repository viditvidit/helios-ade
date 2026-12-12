//! Workspace windows share one hub and one owner per chat.

use std::{collections::HashMap, sync::Mutex};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent};

use crate::session_key;

const PREFIX: &str = "chat-";
const MAIN: &str = "main";
const HANDOFF_LIMIT: usize = 8 * 1024 * 1024;

/// The state each open chat window started from, kept so a reload restores the same chat.
#[derive(Default)]
pub struct ChatWindows(Mutex<HashMap<String, Handoff>>, Mutex<HashMap<String, String>>);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Handoff {
    started_at: u64,
    state: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Returned {
    chat_id: String,
}

#[derive(Clone, Serialize)]
struct MainRequest {
    select: String,
}

fn chat_label(chat_id: &str) -> Result<String, String> {
    Ok(format!("{PREFIX}{}", session_key(chat_id)?))
}

fn chat_of(label: &str) -> Option<&str> {
    label.strip_prefix(PREFIX)
}

#[cfg(all(target_os = "macos", feature = "macos-promotion"))]
pub fn is_workspace(label: &str) -> bool {
    label == MAIN || chat_of(label).is_some()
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
    chat_id: String,
    title: String,
    started_at: u64,
    state: String,
) -> Result<(), String> {
    let label = chat_label(&chat_id)?;
    if state.len() > HANDOFF_LIMIT {
        return Err("This workspace is too large to move to a new window.".into());
    }
    {
        let mut owners = windows.1.lock().map_err(|_| "Chat windows are unavailable.")?;
        if let Some(owner) = owners.get(&chat_id).filter(|owner| owner.as_str() != window.label()) {
            let owner = app.get_window(owner);
            drop(owners);
            if let Some(owner) = owner {
                reveal(&owner);
            }
            return Ok(());
        }
        owners.insert(chat_id.clone(), label.clone());
    }
    windows
        .0
        .lock()
        .map_err(|_| "Chat windows are unavailable.")?
        .insert(label.clone(), Handoff { started_at, state });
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
        if let Ok(mut handoffs) = windows.0.lock() {
            handoffs.remove(&label);
        }
        if let Ok(mut owners) = windows.1.lock() {
            owners.insert(chat_id, window.label().to_owned());
        }
        return Err(error.to_string());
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
        .get(window.label())
        .cloned()
        .ok_or_else(|| "This chat window has no saved chat. Close it and move the chat again.".into())
}

/// Chats that are open in their own windows.
#[tauri::command]
pub fn chat_windows(app: AppHandle) -> Vec<String> {
    app.windows()
        .keys()
        .filter_map(|label| chat_of(label).map(str::to_owned))
        .collect()
}

/// Focuses the owning window, or reserves the chat for the caller when opening it.
#[tauri::command]
pub fn focus_chat_window(app: AppHandle, window: Window, windows: State<'_, ChatWindows>, chat_id: String, claim: Option<bool>) -> Result<bool, String> {
    let mut owners = windows.1.lock().map_err(|_| "Chat windows are unavailable.")?;
    if let Some(owner) = owners.get(&chat_id).filter(|owner| owner.as_str() != window.label()) {
        let owner = app.get_window(owner);
        drop(owners);
        if let Some(owner) = owner {
            reveal(&owner);
            let _ = app.emit_to(owner.label(), "chat-window-request", MainRequest {
                select: chat_id,
            });
        }
        return Ok(true);
    }
    if claim == Some(true) {
        owners.insert(chat_id, window.label().to_owned());
    }
    Ok(false)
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
        }
        // Closing a chat window, by any route, returns its chat to the main window without selecting it.
        WindowEvent::Destroyed => {
            if let Ok(mut owners) = app.state::<ChatWindows>().1.lock() {
                owners.retain(|_, owner| owner != window.label());
            }
            let Some(chat_id) = chat_of(window.label()) else {
                return;
            };
            if let Ok(mut handoffs) = app.state::<ChatWindows>().0.lock() {
                handoffs.remove(window.label());
            }
            let _ = app.emit_to(
                tauri::EventTarget::any(),
                "chat-window-closed",
                Returned {
                    chat_id: chat_id.to_owned(),
                },
            );
            if !app.windows().keys().any(|label| label != window.label() && chat_of(label).is_some())
                && app.get_window(MAIN).is_some_and(|main| !main.is_visible().unwrap_or(true))
            {
                reveal_main(app);
            }
        }
        _ => {}
    }
}
