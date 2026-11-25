use objc2_app_kit::{NSView, NSWindow};
use tauri::{
    menu::{Menu, MenuEvent, MenuItem},
    webview::PlatformWebview,
    AppHandle, Manager, Wry,
};

const CLOSE: &str = "helios-close";
const CLOSE_WINDOW: &str = "helios-close-window";
const NEW_TAB: &str = "helios-new-tab";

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
    Ok(menu)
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
            let renderer = main.clone();
            let _ = main.with_webview(move |platform| {
                if crate::html_output::has_focus() {
                    let _ = renderer.eval("window.dispatchEvent(new Event('helios-close-html-output'))");
                    let _ = renderer.set_focus();
                    return;
                }
                let preview = preview_has_focus(&platform);
                let script = format!(
                    "window.dispatchEvent(new CustomEvent('helios-close-workbench', {{ cancelable: true, detail: {preview} }}))"
                );
                let focus_target = renderer.clone();
                let _ = renderer.eval_with_callback(script, move |result| {
                    if result == "true" {
                        close_window(&app);
                    } else if result == "false" && preview {
                        let _ = focus_target.set_focus();
                    }
                });
            });
        }
        _ => {}
    }
}
