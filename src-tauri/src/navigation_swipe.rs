use std::ffi::c_void;

use tauri::{plugin, Runtime};

extern "C" {
    fn helios_observe_navigation_swipes(view: *mut c_void);
    #[cfg(feature = "macos-promotion")]
    fn helios_prefer_display_refresh_rate(view: *mut c_void);
}

pub fn plugin<R: Runtime>() -> plugin::TauriPlugin<R> {
    plugin::Builder::new("navigation-swipe")
        .on_webview_ready(|view| {
            // The workspace webview shares its label with its window. Workbench previews do not.
            if view.label() == view.window().label() {
                #[cfg(feature = "macos-promotion")]
                let workspace = crate::chat_windows::is_workspace(view.label());
                let _ = view.with_webview(move |platform| unsafe {
                    #[cfg(feature = "macos-promotion")]
                    if workspace {
                        helios_prefer_display_refresh_rate(platform.inner());
                    }
                    helios_observe_navigation_swipes(platform.inner())
                });
            }
        })
        .build()
}
