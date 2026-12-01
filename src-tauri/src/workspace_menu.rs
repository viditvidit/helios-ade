use objc2_app_kit::{NSView, NSWindow};
use tauri::{
    menu::{Menu, MenuEvent, MenuItem, Submenu},
    webview::PlatformWebview,
    AppHandle, Manager, Wry,
};

const CLOSE: &str = "helios-close";
const CLOSE_WINDOW: &str = "helios-close-window";
const NEW_TAB: &str = "helios-new-tab";
const WORKSPACE: &str = "helios-workspace-shortcuts";
const SHORTCUTS: &[(&str, &str)] = &[
    ("files", "Quick Open File"),
    ("contents", "Search Project Files"),
    ("model", "Select Model and Account"),
    ("computer", "Select Computer"),
    ("attention", "Next Needs Attention"),
    ("focusNext", "Focus Next Workspace Area"),
    ("find", "Find in Focused Pane"),
    ("permissions", "Select Chat Permissions"),
    ("fullView", "Toggle Sidebar Full View"),
    ("theme", "Change Theme"),
];

pub fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::default(app)?;
    let close = MenuItem::with_id(app, CLOSE, "Close", true, Some("Cmd+W"))?;
    let close_window = MenuItem::with_id(app, CLOSE_WINDOW, "Close Window", true, None::<&str>)?;
    let new_tab = MenuItem::with_id(app, NEW_TAB, "New Tab", true, Some("Cmd+T"))?;
    // Tauri installs an AppKit Close action with the same shortcut in both menus.
    for item in menu.items()? {
        let Some(submenu) = item.as_submenu() else {
            continue;
        };
        let replacement = match submenu.text()?.as_str() {
            "File" => {
                submenu.insert(&new_tab, 0)?;
                &close
            }
            "Window" => &close_window,
            _ => continue,
        };
        for (index, item) in submenu.items()?.into_iter().enumerate() {
            if let Some(predefined) = item.as_predefined_menuitem() {
                if predefined.text()? == "Close" {
                    submenu.remove_at(index)?;
                    submenu.insert(replacement, index)?;
                    break;
                }
            }
        }
    }
    let shortcuts = Submenu::with_id(app, WORKSPACE, "Workspace", true)?;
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
    Ok(())
}

fn close_window(app: &AppHandle) {
    if let Some(window) = app.get_window("main") {
        let _ = window.close();
    }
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
        slot.store(preview_has_focus(&platform), std::sync::atomic::Ordering::SeqCst);
    });
    focused.load(std::sync::atomic::Ordering::SeqCst)
}

pub fn on_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        CLOSE_WINDOW => close_window(app),
        NEW_TAB => {
            if let Some(main) = app.get_webview("main") {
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
            let Some(main) = app.get_webview("main") else {
                return;
            };
            let app = app.clone();
            let preview = preview_focused(&main);
            let script = format!(
                "window.dispatchEvent(new CustomEvent('helios-close-workbench', {{ cancelable: true, detail: {preview} }}))"
            );
            let renderer = main.clone();
            let _ = main.eval_with_callback(script, move |result| {
                if result == "true" {
                    close_window(&app);
                } else if result == "false" && preview {
                    let _ = renderer.set_focus();
                }
            });
        }
        id => {
            let Some((id, _)) = SHORTCUTS.iter().find(|(known, _)| *known == id) else {
                return;
            };
            let Some(main) = app.get_webview("main") else {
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
