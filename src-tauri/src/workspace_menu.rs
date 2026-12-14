use objc2_app_kit::{NSView, NSWindow};
use tauri::{
    menu::{Menu, MenuEvent, MenuItem, Submenu},
    webview::PlatformWebview,
    AppHandle, Manager, Wry,
};

const CLOSE: &str = "helios-close";
const CLOSE_WINDOW: &str = "helios-close-window";
const COPY: &str = "helios-copy";
const PASTE: &str = "helios-paste";
const NEW_WINDOW: &str = "helios-new-window";
const NEW_TAB: &str = "helios-new-tab";
const NEXT_TAB: &str = "helios-next-tab";
const PREVIOUS_TAB: &str = "helios-previous-tab";
const BROWSER_ADDRESS: &str = "helios-browser-address";
const ZOOM_IN: &str = "helios-zoom-in";
const ZOOM_OUT: &str = "helios-zoom-out";
const ZOOM_RESET: &str = "helios-zoom-reset";
const HARD_RELOAD: &str = "helios-browser-hard-reload";
const BROWSER_INSPECT: &str = "helios-browser-inspect";
const BROWSER_REFRESH: &str = "helios-browser-refresh";
const SHOW_CONVERSATION: &str = "helios-show-conversation";
const HIDE_CONVERSATION: &str = "helios-hide-conversation";
const WORKSPACE: &str = "helios-workspace-shortcuts";
const SHORTCUTS: &[(&str, &str)] = &[
    ("files", "Quick Open File"),
    ("contents", "Search Project Files"),
    ("model", "Select Model and Account"),
    ("computer", "Select Computer"),
    ("attention", "Next Needs Attention"),
    ("splitView", "Toggle Split View"),
    ("focusPrimaryPane", "Focus Primary Chat Pane"),
    ("focusSecondaryPane", "Focus Secondary Chat Pane"),
    ("focusNext", "Focus Next Workspace Area"),
    ("find", "Find in Focused Pane"),
    ("permissions", "Select Chat Permissions"),
    ("fullView", "Toggle Sidebar Full View"),
    ("theme", "Change Theme"),
    ("navigateBack", "Navigate Back"),
    ("navigateForward", "Navigate Forward"),
];

pub fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::default(app)?;
    let close = MenuItem::with_id(app, CLOSE, "Close", true, Some("Cmd+W"))?;
    let close_window = MenuItem::with_id(app, CLOSE_WINDOW, "Close Window", true, None::<&str>)?;
    let new_window = MenuItem::with_id(app, NEW_WINDOW, "New Window", true, None::<&str>)?;
    let new_tab = MenuItem::with_id(app, NEW_TAB, "New Tab", true, Some("Cmd+T"))?;
    let copy = MenuItem::with_id(app, COPY, "Copy", true, Some("Cmd+C"))?;
    let paste = MenuItem::with_id(app, PASTE, "Paste", true, Some("Cmd+V"))?;
    // Tauri installs an AppKit Close action with the same shortcut in both menus.
    for item in menu.items()? {
        let Some(submenu) = item.as_submenu() else {
            continue;
        };
        let title = submenu.text()?;
        match title.as_str() {
            "File" => {
                submenu.insert(&new_tab, 0)?;
                submenu.insert(&new_window, 0)?;
            }
            "Window" | "Edit" => {}
            _ => continue,
        }
        for (index, item) in submenu.items()?.into_iter().enumerate() {
            let Some(predefined) = item.as_predefined_menuitem() else {
                continue;
            };
            let label = predefined.text()?;
            let replacement = match (title.as_str(), label.trim_start_matches('&')) {
                ("File", "Close" | "Close Window") => &close,
                ("Window", "Close" | "Close Window") => &close_window,
                ("Edit", "Copy") => &copy,
                ("Edit", "Paste") => &paste,
                _ => continue,
            };
            submenu.remove_at(index)?;
            submenu.insert(replacement, index)?;
        }
    }
    let shortcuts = Submenu::with_id(app, WORKSPACE, "Workspace", true)?;
    shortcuts.append(&MenuItem::with_id(
        app,
        BROWSER_ADDRESS,
        "Focus Browser Address",
        true,
        Some("Cmd+L"),
    )?)?;
    shortcuts.append(&MenuItem::with_id(
        app,
        BROWSER_REFRESH,
        "Refresh Browser",
        true,
        Some("Cmd+R"),
    )?)?;
    for (id, label, key) in [
        (HARD_RELOAD, "Hard Reload", "Cmd+Shift+R"),
        (ZOOM_IN, "Zoom In on Page", "Cmd+Equal"),
        (ZOOM_OUT, "Zoom Out on Page", "Cmd+Minus"),
        (ZOOM_RESET, "Reset Page Zoom", "Cmd+0"),
    ] {
        shortcuts.append(&MenuItem::with_id(app, id, label, true, Some(key))?)?;
    }
    shortcuts.append(&MenuItem::with_id(app, BROWSER_INSPECT, "Open Developer Tools", true, Some("Cmd+Alt+I"))?)?;
    shortcuts.append(&MenuItem::with_id(app, SHOW_CONVERSATION, "Show Conversation", true, Some("Cmd+Shift+Up"))?)?;
    shortcuts.append(&MenuItem::with_id(app, HIDE_CONVERSATION, "Hide Conversation", true, Some("Cmd+Shift+Down"))?)?;
    shortcuts.append(&MenuItem::with_id(
        app,
        NEXT_TAB,
        "Next Tab",
        true,
        Some("Ctrl+Tab"),
    )?)?;
    shortcuts.append(&MenuItem::with_id(
        app,
        PREVIOUS_TAB,
        "Previous Tab",
        true,
        None::<&str>,
    )?)?;
    for (id, label) in SHORTCUTS {
        shortcuts.append(&MenuItem::with_id(app, *id, *label, true, None::<&str>)?)?;
    }
    menu.insert(&shortcuts, 3)?;
    Ok(menu)
}

#[tauri::command]
pub fn set_workspace_shortcuts(
    app: AppHandle,
    bindings: std::collections::HashMap<String, String>,
) -> Result<(), String> {
    let menu = app
        .menu()
        .and_then(|menu| menu.get(WORKSPACE))
        .ok_or("The Workspace menu is unavailable.")?;
    let shortcuts = menu
        .as_submenu()
        .ok_or("The Workspace menu is unavailable.")?;
    for (id, _) in SHORTCUTS {
        let item = shortcuts
            .get(*id)
            .ok_or("A Workspace menu item is unavailable.")?;
        if let Some(item) = item.as_menuitem() {
            let accelerator = bindings
                .get(*id)
                .map(String::as_str)
                .filter(|key| !key.is_empty());
            item.set_accelerator(accelerator)
                .map_err(|error| error.to_string())?;
        }
    }
    app.run_on_main_thread(|| unsafe { helios_set_workspace_back_tab() })
        .map_err(|error| error.to_string())?;
    Ok(())
}

/// The renderer of the focused Helios window: the main window or a chat window.
fn renderer(app: &AppHandle) -> Option<tauri::Webview> {
    app.windows()
        .into_values()
        .find(|window| window.is_focused().unwrap_or(false))
        .and_then(|window| app.get_webview(window.label()))
        .or_else(|| app.get_webview("main"))
}

fn close_window(renderer: &tauri::Webview) {
    let _ = renderer.window().close();
}

fn preview_has_focus(platform: &PlatformWebview) -> bool {
    // Tauri supplies the live WKWebView and its window on the AppKit main thread.
    let main = unsafe { platform.inner().cast::<NSView>().as_ref() };
    let window = unsafe { platform.ns_window().cast::<NSWindow>().as_ref() };
    let (Some(main), Some(window)) = (main, window) else {
        return false;
    };
    let mut responder = window
        .firstResponder()
        .and_then(|view| view.downcast::<NSView>().ok());
    while let Some(view) = responder {
        if view.class() == main.class() {
            return !std::ptr::eq(&*view, main);
        }
        // Child previews use the same WKWebView class as the renderer.
        responder = unsafe { view.superview() };
    }
    false
}

// Reads focus inside `with_webview`, which holds the webview lock. Evaluating scripts from that
// closure re-enters the lock and freezes the main thread, so callers evaluate after this returns.
fn preview_focused(main: &tauri::Webview) -> bool {
    let focused = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let slot = focused.clone();
    let _ = main.with_webview(move |platform| {
        slot.store(
            preview_has_focus(&platform),
            std::sync::atomic::Ordering::SeqCst,
        );
    });
    focused.load(std::sync::atomic::Ordering::SeqCst)
}

extern "C" {
    fn helios_set_workspace_back_tab();
    fn helios_forward_edit_action(paste: bool);
    fn helios_write_board_clipboard(value: *const std::ffi::c_char);
    fn helios_read_board_clipboard() -> *mut std::ffi::c_char;
}

fn edit_clipboard(app: &AppHandle, paste: bool) {
    let Some(main) = renderer(app) else {
        return;
    };
    if preview_focused(&main) {
        unsafe { helios_forward_edit_action(paste) };
        return;
    }

    // WKWebView's native edit selectors depend on a text selection or editable field.
    // Ask the renderer only for an active board target and leave all text editing to AppKit.
    let action = if paste { "target" } else { "copy" };
    let result = if paste { "board" } else { "text" };
    let script = format!(
        "(() => {{ const detail = {{ action: '{action}' }}; window.dispatchEvent(new CustomEvent('helios-board-clipboard', {{ detail }})); return detail.{result} ?? null; }})()"
    );
    let renderer = main.clone();
    let _ = main.eval_with_callback(script, move |result| {
        let Ok(value) = serde_json::from_str::<String>(&result) else {
            unsafe { helios_forward_edit_action(paste) };
            return;
        };
        if !paste {
            if let Ok(text) = std::ffi::CString::new(value) {
                unsafe { helios_write_board_clipboard(text.as_ptr()) };
            }
            return;
        }
        let clipboard = unsafe { helios_read_board_clipboard() };
        if clipboard.is_null() {
            unsafe { helios_forward_edit_action(true) };
            return;
        }
        let payload = unsafe { std::ffi::CStr::from_ptr(clipboard) }
            .to_string_lossy()
            .into_owned();
        unsafe { libc::free(clipboard.cast()) };
        let board = serde_json::json!(value);
        let _ = renderer.eval(format!(
            "window.dispatchEvent(new CustomEvent('helios-board-clipboard', {{ detail: {{ ...{payload}, action: 'paste', board: {board} }} }}))"
        ));
    });
}

pub fn on_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        CLOSE_WINDOW => {
            if let Some(renderer) = renderer(app) {
                close_window(&renderer);
            }
        }
        COPY => edit_clipboard(app, false),
        PASTE => edit_clipboard(app, true),
        SHOW_CONVERSATION | HIDE_CONVERSATION => {
            if let Some(main) = renderer(app) {
                let action = if event.id().as_ref() == SHOW_CONVERSATION { "show" } else { "hide" };
                let _ = main.eval(format!("window.dispatchEvent(new CustomEvent('helios-conversation-shortcut', {{ detail: '{action}' }}))"));
            }
        }
        action @ (BROWSER_INSPECT | HARD_RELOAD | ZOOM_IN | ZOOM_OUT | ZOOM_RESET) => {
            if let Some(main) = renderer(app).filter(|view| view.window().is_focused().unwrap_or(false)) {
                let tool = match action {
                    HARD_RELOAD => "hardReload",
                    ZOOM_IN => "zoomIn",
                    ZOOM_OUT => "zoomOut",
                    ZOOM_RESET => "zoomReset",
                    _ => "inspect",
                };
                let focused = preview_focused(&main);
                let _ = main.eval(format!("window.dispatchEvent(new CustomEvent('helios-browser-tool', {{ detail: {{ tool: '{tool}', focused: {focused} }} }}))"));
            }
        }
        BROWSER_ADDRESS | BROWSER_REFRESH => {
            let Some(main) = renderer(app) else {
                return;
            };
            let address = event.id().as_ref() == BROWSER_ADDRESS;
            let action = if address { "address" } else { "refresh" };
            let preview = address && preview_focused(&main);
            let renderer = main.clone();
            let _ = main.eval_with_callback(&format!(
                "window.dispatchEvent(new CustomEvent('helios-browser-shortcut', {{ cancelable: true, detail: '{action}' }}))"
            ), move |result| {
                if result == "false" && preview {
                    let _ = renderer.set_focus();
                }
            });
        }
        NEXT_TAB | PREVIOUS_TAB => {
            let Some(main) = renderer(app) else {
                return;
            };
            let preview = preview_focused(&main);
            let shift = event.id().as_ref() == PREVIOUS_TAB;
            // Route through the renderer's existing key handlers, including the focused terminal.
            let script = format!(
                "(({preview} ? document.querySelector('[data-slot=workbench]') : document.activeElement) ?? document.body).dispatchEvent(new KeyboardEvent('keydown', {{ key: 'Tab', ctrlKey: true, shiftKey: {shift}, bubbles: true, cancelable: true }}))"
            );
            let renderer = main.clone();
            let _ = main.eval_with_callback(&script, move |result| {
                if result == "false" && preview {
                    let _ = renderer.set_focus();
                }
            });
        }
        NEW_WINDOW => {
            if let Some(window) = renderer(app) {
                let _ = window.eval("window.dispatchEvent(new Event('helios-new-window'))");
            }
        }
        NEW_TAB => {
            if let Some(main) = renderer(app) {
                let renderer = main.clone();
                let _ = main.eval_with_callback(
                    "window.dispatchEvent(new Event('helios-new-workbench-tab', { cancelable: true }))",
                    move |result| {
                        if result == "false" {
                            let _ = renderer.set_focus();
                        }
                    },
                );
            }
        }
        CLOSE => {
            let Some(main) = renderer(app) else {
                return;
            };
            let preview = preview_focused(&main);
            let script = format!(
                "window.dispatchEvent(new CustomEvent('helios-close-workbench', {{ cancelable: true, detail: {preview} }}))"
            );
            let renderer = main.clone();
            let _ = main.eval_with_callback(script, move |result| {
                if result == "true" {
                    close_window(&renderer);
                } else if result == "false" && preview {
                    let _ = renderer.set_focus();
                }
            });
        }
        id => {
            let Some((id, _)) = SHORTCUTS.iter().find(|(known, _)| *known == id) else {
                return;
            };
            let Some(main) = renderer(app) else {
                return;
            };
            let preview = preview_focused(&main);
            let script = format!(
                "window.dispatchEvent(new CustomEvent('helios-workspace-shortcut', {{ cancelable: true, detail: {{ id: '{id}', preview: {preview} }} }}))"
            );
            let renderer = main.clone();
            let _ = main.eval_with_callback(script, move |result| {
                if result == "false" && preview {
                    let _ = renderer.set_focus();
                }
            });
        }
    }
}
