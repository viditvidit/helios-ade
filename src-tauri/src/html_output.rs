use serde::Deserialize;
use tauri::AppHandle;

#[derive(Clone, Copy, Deserialize)]
#[repr(C)]
pub struct Bounds {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    Open { html: String, frame: Bounds },
    Layout { frame: Bounds, visible: Bounds },
    Hide,
    Close,
    Focus,
}

#[tauri::command]
pub async fn html_output_control(app: AppHandle, id: String, action: Action) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return mac::control(app, id, action);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, id, action);
        Err("Interactive HTML requires the macOS desktop app.".into())
    }
}

#[cfg(target_os = "macos")]
pub use mac::{has_focus, reset};

#[cfg(target_os = "macos")]
mod mac {
    use super::{Action, Bounds};
    use crate::session_key;
    use std::ffi::{c_char, c_void, CStr, CString};
    use tauri::{AppHandle, Emitter, Manager};

    extern "C" {
        fn helios_html_open(
            parent: *mut c_void,
            id: *const c_char,
            html: *const u8,
            length: usize,
            frame: Bounds,
            context: *mut c_void,
            notify: extern "C" fn(*mut c_void, *const c_char),
            release: extern "C" fn(*mut c_void),
        );
        fn helios_html_layout(id: *const c_char, frame: Bounds, visible: Bounds);
        fn helios_html_hide(id: *const c_char);
        fn helios_html_close(id: *const c_char);
        fn helios_html_focus(id: *const c_char);
        fn helios_html_has_focus() -> bool;
    }

    struct PreviewEvents {
        app: AppHandle,
        id: String,
    }

    extern "C" fn notify(context: *mut c_void, error: *const c_char) {
        let events = unsafe { &*context.cast::<PreviewEvents>() };
        let error = (!error.is_null()).then(|| {
            unsafe { CStr::from_ptr(error) }
                .to_string_lossy()
                .into_owned()
        });
        let _ = events
            .app
            .emit_to("main", "helios-html-output", (&events.id, error));
    }

    extern "C" fn release(context: *mut c_void) {
        drop(unsafe { Box::from_raw(context.cast::<PreviewEvents>()) });
    }

    impl Bounds {
        fn valid(self) -> bool {
            [self.left, self.top]
                .iter()
                .all(|n| (-32768.0..=32768.0).contains(n))
                && [self.width, self.height]
                    .iter()
                    .all(|n| (1.0..=32768.0).contains(n))
        }
    }

    pub fn control(app: AppHandle, id: String, action: Action) -> Result<(), String> {
        let key = CString::new(session_key(&id)?).map_err(|error| error.to_string())?;
        match &action {
            Action::Open { html, frame }
                if html.is_empty() || html.len() > 512 * 1024 || !frame.valid() =>
            {
                return Err("Invalid HTML output size.".into())
            }
            Action::Layout { frame, visible } if !frame.valid() || !visible.valid() => {
                return Err("Invalid HTML viewer dimensions.".into())
            }
            _ => {}
        }
        let main = app
            .get_webview("main")
            .ok_or("The workspace window is unavailable.")?;
        main.with_webview(move |view| unsafe {
            match action {
                Action::Open { html, frame } => {
                    let context = Box::into_raw(Box::new(PreviewEvents { app, id })).cast();
                    helios_html_open(
                        view.inner(),
                        key.as_ptr(),
                        html.as_ptr(),
                        html.len(),
                        frame,
                        context,
                        notify,
                        release,
                    );
                }
                Action::Layout { frame, visible } => {
                    helios_html_layout(key.as_ptr(), frame, visible)
                }
                Action::Hide => helios_html_hide(key.as_ptr()),
                Action::Close => helios_html_close(key.as_ptr()),
                Action::Focus => helios_html_focus(key.as_ptr()),
            }
        })
        .map_err(|error| error.to_string())
    }

    pub fn has_focus() -> bool {
        // The workspace menu calls this on the AppKit thread.
        unsafe { helios_html_has_focus() }
    }

    pub fn reset() {
        unsafe { helios_html_close(std::ptr::null()) }
    }
}
