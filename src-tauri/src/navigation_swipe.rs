use std::ffi::c_void;

use tauri::{plugin, Runtime};

extern "C" {
    fn helios_observe_navigation_swipes(view: *mut c_void);
}

pub fn plugin<R: Runtime>() -> plugin::TauriPlugin<R> {
    plugin::Builder::new("navigation-swipe")
        .on_webview_ready(|view| {
            // The workspace webview shares its label with its window. Workbench previews do not.
            if view.label() == view.window().label() {
                let _ = view.with_webview(|platform| unsafe {
                    helios_observe_navigation_swipes(platform.inner())
                });
            }
        })
        .build()
}
