use serde::{Deserialize, Serialize};
use tauri::{
    webview::{DownloadEvent, NewWindowResponse, PermissionResponse, WebviewBuilder},
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Url, Webview, WebviewUrl,
};

use crate::session_key;

#[repr(C)]
#[derive(Clone, Copy, Deserialize)]
pub struct Bounds {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
}

impl Bounds {
    fn rect(self) -> Result<Rect, String> {
        if ![self.left, self.top, self.width, self.height]
            .iter()
            .all(|value| (0.0..=32768.0).contains(value))
            || self.width < 1.0
            || self.height < 1.0
        {
            return Err("Invalid browser pane dimensions.".into());
        }
        Ok(Rect {
            position: LogicalPosition::new(self.left, self.top).into(),
            size: LogicalSize::new(self.width, self.height).into(),
        })
    }
}

#[repr(C)]
#[derive(Deserialize)]
pub struct Cutout {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
    radius: f64,
}

fn layout_preview(
    view: &Webview,
    bounds: Option<Bounds>,
    cutouts: Vec<Cutout>,
) -> Result<(), String> {
    let rect = bounds.map(Bounds::rect).transpose()?;
    if cutouts.len() > 128
        || cutouts.iter().any(|cutout| {
            !(-32768.0..=32768.0).contains(&cutout.left)
                || !(-32768.0..=32768.0).contains(&cutout.top)
                || !(1.0..=32768.0).contains(&cutout.width)
                || !(1.0..=32768.0).contains(&cutout.height)
                || !(0.0..=32768.0).contains(&cutout.radius)
        })
    {
        return Err("Invalid browser overlay dimensions.".into());
    }
    #[cfg(target_os = "macos")]
    {
        extern "C" {
            fn helios_preview_layout(
                view: *mut std::ffi::c_void,
                bounds: *const Bounds,
                cutouts: *const Cutout,
                count: usize,
            );
        }
        let _ = rect;
        view.with_webview(move |platform| {
            let bounds = bounds.as_ref().map_or(std::ptr::null(), std::ptr::from_ref);
            unsafe {
                helios_preview_layout(platform.inner(), bounds, cutouts.as_ptr(), cutouts.len())
            }
        })
        .map_err(|error| error.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        match rect {
            Some(rect) => view.set_bounds(rect).and_then(|_| view.show()),
            None => view.hide(),
        }
        .map_err(|error| error.to_string())
    }
}

fn hide_window_previews(app: &AppHandle, window_label: &str, except: Option<&str>) {
    for (label, view) in app.webviews() {
        if label.starts_with("preview-")
            && except != Some(label.as_str())
            && view.window().label() == window_label
        {
            let _ = layout_preview(&view, None, Vec::new());
        }
    }
}

fn close_window_previews(app: &AppHandle, window_label: &str) {
    for (label, view) in app.webviews() {
        if label.starts_with("preview-") && view.window().label() == window_label {
            let _ = layout_preview(&view, None, Vec::new());
            let _ = view.close();
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    Attach {
        url: String,
        bounds: Bounds,
        #[serde(default)]
        navigate: bool,
        #[serde(default)]
        cutouts: Vec<Cutout>,
    },
    Navigate {
        url: String,
    },
    Layout {
        bounds: Option<Bounds>,
        #[serde(default)]
        cutouts: Vec<Cutout>,
    },
    Suspend,
    Back,
    Forward,
    Reload,
    Retry,
    OpenExternal,
    Location,
    Close,
    HideAll,
    CloseAll,
}

#[derive(Clone, Deserialize, Serialize)]
struct PageDetails {
    url: String,
    title: String,
    favicon: Option<String>,
}

fn report_page(app: AppHandle, view: &Webview, session_id: String, url: String) {
    let owner = view.window().label().to_owned();
    let _ = view.eval_with_callback(include_str!("browser_page.js"), move |result| {
        if result.len() > 32_768 {
            return;
        }
        let Ok(mut page) = serde_json::from_str::<PageDetails>(&result) else {
            return;
        };
        if page.url != url {
            return;
        }
        page.title = page.title.trim().chars().take(300).collect();
        page.favicon = page.favicon.filter(|icon| {
            icon.strip_prefix("data:image/png;base64,")
                .is_some_and(|data| {
                    !data.is_empty()
                        && data.len() <= 8192
                        && data.bytes().all(|byte| {
                            byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'/' | b'=')
                        })
                })
        });
        let _ = app.emit_to(owner.as_str(), "browser-page", (&session_id, page));
    });
}

fn allowed(url: &Url, dev: Option<&Url>) -> bool {
    matches!(url.scheme(), "http" | "https")
        && url
            .host_str()
            .is_some_and(|host| host.trim_end_matches('.') != "tauri.localhost")
        && url.username().is_empty()
        && url.password().is_none()
        && !dev.is_some_and(|own| url.origin() == own.origin())
}

fn destination(app: &AppHandle, value: &str) -> Result<Url, String> {
    let url = Url::parse(value).map_err(|_| "Enter a valid address.")?;
    if allowed(&url, app.config().build.dev_url.as_ref()) {
        Ok(url)
    } else {
        Err("The browser pane accepts HTTP and HTTPS pages outside the Helios app.".into())
    }
}

fn loopback(url: &Url) -> bool {
    let Some(host) = url.host_str() else {
        return false;
    };
    let host = host.trim_end_matches('.');
    if host == "localhost" || host.ends_with(".localhost") {
        return true;
    }
    host.trim_matches(['[', ']'])
        .parse::<std::net::IpAddr>()
        .is_ok_and(|ip| match ip {
            std::net::IpAddr::V4(v4) => v4.is_loopback() || v4.is_unspecified(),
            std::net::IpAddr::V6(v6) => {
                v6.is_loopback()
                    || v6.is_unspecified()
                    || v6
                        .to_ipv4_mapped()
                        .is_some_and(|v4| v4.is_loopback() || v4.is_unspecified())
            }
        })
}

#[tauri::command]
pub fn browser_external_preference(app: AppHandle, enabled: Option<bool>) -> Result<bool, String> {
    use std::fs;

    let root = app
        .path()
        .app_config_dir()
        .map_err(|error| error.to_string())?;
    let path = root.join("allow-localhost-external");
    if let Some(enabled) = enabled {
        fs::create_dir_all(&root).map_err(|error| error.to_string())?;
        let tmp = root.join(format!("browser-{}.tmp", uuid::Uuid::new_v4()));
        let result = fs::write(&tmp, if enabled { "true" } else { "false" })
            .and_then(|_| fs::rename(&tmp, &path));
        if let Err(error) = result {
            let _ = fs::remove_file(tmp);
            return Err(error.to_string());
        }
        return Ok(enabled);
    }
    Ok(fs::read_to_string(path).is_ok_and(|value| value == "true"))
}

#[tauri::command]
pub async fn open_external_url(app: AppHandle, url: String) -> Result<(), String> {
    let url = destination(&app, &url)?;
    if loopback(&url) && !browser_external_preference(app, None)? {
        return Err("Allow localhost in external browser in Settings → Browser first.".into());
    }
    open::that_detached(url.as_str()).map_err(|error| error.to_string())
}

fn attach(
    app: &AppHandle,
    window: &tauri::Window,
    label: String,
    url: Url,
    bounds: Bounds,
    navigate: bool,
    cutouts: Vec<Cutout>,
) -> Result<Webview, String> {
    let rect = bounds.rect()?;
    if let Some(view) = app.get_webview(&label) {
        // A chat moved to its own window keeps its open pages.
        if view.window().label() != window.label() {
            view.reparent(window).map_err(|error| error.to_string())?;
        }
        if navigate {
            view.navigate(url).map_err(|error| error.to_string())?;
        }
        layout_preview(&view, Some(bounds), cutouts)?;
        return Ok(view);
    }

    let dev = app.config().build.dev_url.clone();
    let popup_app = app.clone();
    let popup_label = label.clone();
    let load_app = app.clone();
    let load_label = label.clone();
    // Install the macOS load observer before the first real navigation.
    #[cfg(target_os = "macos")]
    let initial = Url::parse("about:blank").unwrap();
    #[cfg(not(target_os = "macos"))]
    let initial = url;
    let view = WebviewBuilder::new(label, WebviewUrl::External(initial))
        .incognito(true)
        .initialization_script(r#"
            (() => {
                const stopBounce = () => document.documentElement.style.setProperty('overscroll-behavior-y', 'none', 'important');
                if (document.documentElement) stopBounce();
                else document.addEventListener('DOMContentLoaded', stopBounce, { once: true });
            })();
        "#)
        .on_page_load(move |view, _| {
            let _ = load_app.emit_to(view.window().label(), "browser-load", &load_label);
        })
        .on_navigation(move |url| allowed(url, dev.as_ref()))
        .on_permission_request(|_, _| PermissionResponse::Deny)
        .on_download(|_, event| !matches!(event, DownloadEvent::Requested { .. }))
        .on_new_window(move |url, _| {
            if allowed(&url, popup_app.config().build.dev_url.as_ref()) {
                let app = popup_app.clone();
                let label = popup_label.clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(view) = app.get_webview(&label) {
                        let _ = view.navigate(url);
                    }
                });
            }
            NewWindowResponse::Deny
        });

    let view = window
        .add_child(view, rect.position, rect.size)
        .map_err(|error| error.to_string())?;
    if let Err(error) = layout_preview(&view, Some(bounds), cutouts) {
        let _ = view.close();
        return Err(error);
    }
    #[cfg(target_os = "macos")]
    {
        extern "C" {
            fn helios_preview_observe_navigation(view: *mut std::ffi::c_void);
        }
        if let Err(error) = view
            .with_webview(|platform| unsafe { helios_preview_observe_navigation(platform.inner()) })
            .and_then(|_| view.navigate(url))
        {
            let _ = view.close();
            return Err(error.to_string());
        }
    }
    Ok(view)
}

#[cfg(target_os = "macos")]
async fn current_location(view: &Webview) -> Result<Location, String> {
    use std::ffi::{c_char, c_void, CStr};

    extern "C" {
        fn helios_preview_copy_location(
            view: *mut c_void,
            state: *mut u8,
            failed_url: *mut *mut c_char,
        ) -> *mut c_char;
    }

    unsafe fn owned_string(bytes: *mut c_char) -> Option<String> {
        if bytes.is_null() {
            return None;
        }
        let string = CStr::from_ptr(bytes).to_str().ok().map(str::to_owned);
        libc::free(bytes.cast());
        string
    }

    let (sender, mut receiver) = tauri::async_runtime::channel(1);
    // Wry 0.57 unwraps WKWebView.URL, which can be nil during the first navigation.
    view.with_webview(move |platform| {
        let mut state = 0;
        let mut failed_url = std::ptr::null_mut();
        let (url, failed_url) = unsafe {
            let url = helios_preview_copy_location(platform.inner(), &mut state, &mut failed_url);
            (owned_string(url), owned_string(failed_url))
        };
        let _ = sender.try_send(Location {
            url: url.and_then(|url| Url::parse(&url).ok()),
            loading: Some(state & 1 != 0),
            can_go_back: Some(state & 2 != 0),
            can_go_forward: Some(state & 4 != 0),
            load_failed: failed_url.is_some(),
            failed_url,
        });
    })
    .map_err(|error| error.to_string())?;
    receiver
        .recv()
        .await
        .ok_or_else(|| "Browser view is unavailable.".into())
}

#[cfg(not(target_os = "macos"))]
async fn current_location(view: &Webview) -> Result<Location, String> {
    Ok(Location {
        url: Some(view.url().map_err(|error| error.to_string())?),
        loading: None,
        can_go_back: None,
        can_go_forward: None,
        load_failed: false,
        failed_url: None,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    url: Option<Url>,
    loading: Option<bool>,
    can_go_back: Option<bool>,
    can_go_forward: Option<bool>,
    #[serde(skip)]
    failed_url: Option<String>,
    load_failed: bool,
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum Response {
    Location(Location),
    Snapshot(String),
}

#[cfg(target_os = "macos")]
async fn snapshot(view: &Webview) -> Option<String> {
    use std::ffi::{c_char, c_void, CStr};
    type Sender = tauri::async_runtime::Sender<Option<String>>;

    extern "C" {
        fn helios_preview_snapshot(
            view: *mut c_void,
            context: *mut c_void,
            complete: unsafe extern "C" fn(*mut c_void, *const c_char),
        );
    }

    unsafe extern "C" fn complete(context: *mut c_void, data: *const c_char) {
        // WebKit returns on the main queue. The bridge calls us once, including on timeout.
        let sender = Box::from_raw(context.cast::<Sender>());
        let image = (!data.is_null())
            .then(|| CStr::from_ptr(data).to_str().ok())
            .flatten()
            .map(|data| format!("data:image/jpeg;base64,{data}"));
        let _ = sender.try_send(image);
    }

    let (sender, mut receiver) = tauri::async_runtime::channel(1);
    view.with_webview(move |platform| unsafe {
        helios_preview_snapshot(
            platform.inner(),
            Box::into_raw(Box::new(sender)).cast(),
            complete,
        );
    })
    .ok()?;
    receiver.recv().await.flatten()
}

#[tauri::command]
pub async fn browser_control(
    app: AppHandle,
    window: tauri::Window,
    session_id: String,
    action: Action,
) -> Result<Option<Response>, String> {
    let action = match action {
        Action::HideAll => {
            hide_window_previews(&app, window.label(), None);
            return Ok(None);
        }
        Action::CloseAll => {
            close_window_previews(&app, window.label());
            return Ok(None);
        }
        action => action,
    };
    let label = format!("preview-{}", session_key(&session_id)?);
    let action = match action {
        Action::Attach {
            url,
            bounds,
            navigate,
            cutouts,
        } => {
            hide_window_previews(&app, window.label(), Some(&label));
            attach(
                &app,
                &window,
                label,
                destination(&app, &url)?,
                bounds,
                navigate,
                cutouts,
            )?;
            return Ok(None);
        }
        action => action,
    };
    let Some(view) = app.get_webview(&label) else {
        return Ok(None);
    };
    if view.window().label() != window.label() {
        return Ok(None);
    }
    let result = match action {
        Action::Navigate { url } => view.navigate(destination(&app, &url)?),
        Action::Layout { bounds, cutouts } => {
            if bounds.is_some() {
                hide_window_previews(&app, window.label(), Some(&label));
            }
            layout_preview(&view, bounds, cutouts)?;
            return Ok(None);
        }
        Action::Suspend => {
            #[cfg(target_os = "macos")]
            let image = snapshot(&view).await;
            #[cfg(not(target_os = "macos"))]
            let image = None;
            layout_preview(&view, None, Vec::new())?;
            return Ok(image.map(Response::Snapshot));
        }
        Action::Back => view.eval("window.history.back()"),
        Action::Forward => view.eval("window.history.forward()"),
        Action::Reload => view.reload(),
        Action::Retry => {
            let failed = current_location(&view)
                .await?
                .failed_url
                .filter(|url| !url.is_empty())
                .ok_or("Enter the address again to retry.")?;
            view.navigate(destination(&app, &failed)?)
        }
        Action::Close => view.close(),
        Action::Location => {
            let mut location = current_location(&view).await?;
            location.url = location
                .url
                .filter(|url| allowed(url, app.config().build.dev_url.as_ref()));
            if let Some(url) = &location.url {
                report_page(app, &view, session_id, url.to_string());
            }
            return Ok(Some(Response::Location(location)));
        }
        Action::OpenExternal => {
            let url = current_location(&view)
                .await?
                .url
                .ok_or("The preview has no page yet.")?;
            open_external_url(app, url.into()).await?;
            return Ok(None);
        }
        Action::Attach { .. } | Action::HideAll | Action::CloseAll => unreachable!(),
    };
    result.map_err(|error| error.to_string())?;
    Ok(None)
}
