#[cfg(target_os = "macos")]
mod tools;

use serde::{Deserialize, Serialize};
use tauri::{
    webview::{
        DownloadEvent, NewWindowFeatures, NewWindowResponse, PermissionKind, PermissionResponse,
        WebviewBuilder,
    },
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Url, Webview, WebviewUrl,
    WebviewWindowBuilder,
};

use crate::{browser_profiles, session_key};

#[repr(C)]
#[derive(Clone, Copy, Deserialize)]
pub struct Bounds {
    left: f64,
    top: f64,
    width: f64,
    height: f64,
    #[serde(default, rename = "logicalWidth")]
    logical_width: f64,
    #[serde(default, rename = "logicalHeight")]
    logical_height: f64,
}

impl Bounds {
    fn rect(self) -> Result<Rect, String> {
        if ![self.left, self.top, self.width, self.height]
            .iter()
            .all(|value| (0.0..=32768.0).contains(value))
            || !((self.logical_width == 0.0 && self.logical_height == 0.0)
                || [self.logical_width, self.logical_height].iter().all(|v| (1.0..=32768.0).contains(v)))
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
        /// The profile's data store; absent for a private tab.
        #[serde(default)]
        profile: Option<String>,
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
    #[cfg(target_os = "macos")]
    HardReload,
    Zoom { percent: u16 },
    #[cfg(target_os = "macos")]
    Appearance { dark: Option<bool> },
    #[cfg(target_os = "macos")]
    Inspect,
    #[cfg(target_os = "macos")]
    Screenshot { destination: tools::Destination },
    #[cfg(target_os = "macos")]
    Find { query: String, backwards: bool },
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

const STOP_BOUNCE: &str = r#"
    (() => {
        const stopBounce = () => document.documentElement.style.setProperty('overscroll-behavior-y', 'none', 'important');
        if (document.documentElement) stopBounce();
        else document.addEventListener('DOMContentLoaded', stopBounce, { once: true });
    })();
"#;

/// The app's light or dark theme, which pages see as `prefers-color-scheme`.
static DARK: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn apply_theme(view: &Webview) {
    #[cfg(target_os = "macos")]
    {
        extern "C" {
            fn helios_preview_set_dark(view: *mut std::ffi::c_void, dark: bool);
        }
        let dark = DARK.load(std::sync::atomic::Ordering::Relaxed);
        let _ = view.with_webview(move |platform| unsafe { helios_preview_set_dark(platform.inner(), dark) });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = view;
}

/// Tabs without an explicit override and all popups follow Helios.
#[tauri::command]
pub fn browser_theme(app: AppHandle, dark: bool) {
    DARK.store(dark, std::sync::atomic::Ordering::Relaxed);
    for (label, view) in app.webviews() {
        if label.starts_with("preview-") || label.starts_with("popup-") {
            apply_theme(&view);
        }
    }
}

/// WKWebView leaves out Safari's `Version/… Safari/…` tokens, so sites such as Google treat tabs as an
/// unknown browser and serve basic pages. Tabs run Safari's WebKit, so identify as the installed Safari.
fn user_agent() -> &'static str {
    static AGENT: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    AGENT.get_or_init(|| {
        #[cfg(target_os = "macos")]
        let version = {
            extern "C" {
                fn helios_browser_safari_version() -> *mut std::ffi::c_char;
            }
            unsafe {
                let raw = helios_browser_safari_version();
                let version = (!raw.is_null())
                    .then(|| std::ffi::CStr::from_ptr(raw).to_string_lossy().into_owned())
                    .filter(|version| version.chars().all(|c| c.is_ascii_digit() || c == '.'));
                if !raw.is_null() {
                    libc::free(raw.cast());
                }
                version
            }
        };
        #[cfg(not(target_os = "macos"))]
        let version: Option<String> = None;
        // macOS reports 10_15_7 in every Safari user agent.
        format!(
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/{} Safari/605.1.15",
            version.as_deref().unwrap_or("18.0")
        )
    })
}

fn navigation_guard(app: &AppHandle) -> impl Fn(&Url) -> bool + Send + 'static {
    let dev = app.config().build.dev_url.clone();
    move |url| allowed(url, dev.as_ref())
}

#[derive(Clone, Serialize)]
struct PermissionRequest {
    origin: String,
    capability: &'static str,
    /// The tab or popup that asked, reloaded after an Allow.
    view: String,
}

/// Native views and popups by profile, so deleting a profile can close the pages using it.
fn profile_views() -> &'static std::sync::Mutex<std::collections::HashMap<String, String>> {
    static VIEWS: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<String, String>>> =
        std::sync::OnceLock::new();
    VIEWS.get_or_init(Default::default)
}

fn track_profile(label: &str, profile: &str) {
    if let Ok(mut views) = profile_views().lock() {
        views.insert(label.to_owned(), profile.to_owned());
    }
}

/// Closes every tab view and popup using `profile` and returns their labels.
pub fn close_profile_views(app: &AppHandle, profile: &str) -> Vec<String> {
    let labels: Vec<String> = profile_views()
        .lock()
        .map(|mut views| {
            let labels = views
                .iter()
                .filter(|(_, owner)| owner.as_str() == profile)
                .map(|(label, _)| label.clone())
                .collect::<Vec<_>>();
            views.retain(|_, owner| owner.as_str() != profile);
            labels
        })
        .unwrap_or_default();
    for label in &labels {
        if let Some(view) = app.get_webview(label) {
            if label.starts_with("popup-") {
                let _ = view.window().close();
            } else {
                let _ = layout_preview(&view, None, Vec::new());
                let _ = view.close();
            }
        }
    }
    labels
}

/// The window showing the opener tab, which owns notices for its popups too.
fn notice_window(app: &AppHandle, opener: &str) -> Option<String> {
    app.get_webview(opener).map(|view| view.window().label().to_owned())
}

/// Remembered site decisions apply at once. WebKit needs the answer synchronously, so an unknown
/// request is declined and the tab asks; an Allow is remembered and the page reloads.
fn permission_handler(
    app: &AppHandle,
    label: String,
    profile: String,
) -> impl Fn(Webview, PermissionKind) -> PermissionResponse + Send + Sync + 'static {
    let app = app.clone();
    move |view, kind| {
        let Some(capability) = browser_profiles::capability(&kind) else {
            return PermissionResponse::Deny;
        };
        let Some(origin) = view
            .url()
            .ok()
            .filter(|url| matches!(url.scheme(), "http" | "https"))
            .map(|url| url.origin().ascii_serialization())
        else {
            return PermissionResponse::Deny;
        };
        match browser_profiles::decision(&app, &profile, &origin, capability) {
            Some(true) => PermissionResponse::Allow,
            Some(false) => PermissionResponse::Deny,
            None => {
                let request = PermissionRequest { origin, capability, view: view.label().to_owned() };
                if let Some(window) = notice_window(&app, &label) {
                    let _ = app.emit_to(window.as_str(), "browser-permission", (&label, request));
                }
                PermissionResponse::Deny
            }
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DownloadNotice {
    name: String,
    path: Option<String>,
    state: &'static str,
}

/// Downloads save to the Downloads folder under WebKit's suggested, de-duplicated name.
fn download_handler(
    app: &AppHandle,
    label: String,
) -> impl Fn(Webview, DownloadEvent<'_>) -> bool + Send + Sync + 'static {
    let app = app.clone();
    // WebKit reports completions by URL only; repeated downloads of one URL finish in order.
    let started = std::sync::Mutex::new(std::collections::HashMap::<
        String,
        std::collections::VecDeque<std::path::PathBuf>,
    >::new());
    move |_view, event| {
        let notice = match event {
            DownloadEvent::Requested { url, destination } => {
                if let Ok(mut started) = started.lock() {
                    started.entry(url.to_string()).or_default().push_back(destination.clone());
                }
                DownloadNotice { name: file_name(destination), path: None, state: "started" }
            }
            DownloadEvent::Finished { url, path, success } => {
                // macOS reports no path on completion, so use the one chosen when it started.
                let path = path
                    .filter(|path| !path.as_os_str().is_empty())
                    .or_else(|| {
                        let mut started = started.lock().ok()?;
                        let queue = started.get_mut(url.as_str())?;
                        let path = queue.pop_front();
                        if queue.is_empty() {
                            started.remove(url.as_str());
                        }
                        path
                    });
                DownloadNotice {
                    name: path.as_deref().map(file_name).unwrap_or_else(|| "File".into()),
                    path: path.filter(|_| success).map(|path| path.to_string_lossy().into_owned()),
                    state: if success { "finished" } else { "failed" },
                }
            }
            _ => return true,
        };
        if let Some(window) = notice_window(&app, &label) {
            let _ = app.emit_to(window.as_str(), "browser-download", (&label, notice));
        }
        true
    }
}

fn file_name(path: &std::path::Path) -> String {
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| "File".into())
}

/// Sized `window.open` calls, such as sign-in popups, open in a small window that keeps
/// `window.opener` and the tab's profile. Other new-window links open a new browser tab.
fn popup_handler(
    app: &AppHandle,
    label: String,
    profile: String,
) -> impl Fn(Url, NewWindowFeatures) -> NewWindowResponse<tauri::Wry> + Send + 'static {
    let app = app.clone();
    move |url, features| {
        let sized = features.size().is_some();
        // Sign-in scripts often open a blank sized popup and set its address afterwards; the
        // popup's navigation guard checks that address.
        let blank = sized && url.as_str() == "about:blank";
        if !blank && !allowed(&url, app.config().build.dev_url.as_ref()) {
            return NewWindowResponse::Deny;
        }
        let Some(owner) = notice_window(&app, &label) else {
            return NewWindowResponse::Deny;
        };
        if !sized {
            let _ = app.emit_to(owner.as_str(), "browser-new-tab", (&label, url.as_str()));
            return NewWindowResponse::Deny;
        }
        match popup_window(&app, &label, &profile, &url, features) {
            Ok(window) => NewWindowResponse::Create { window },
            Err(_) => NewWindowResponse::Deny,
        }
    }
}

fn popup_window(
    app: &AppHandle,
    opener: &str,
    profile: &str,
    url: &Url,
    features: NewWindowFeatures,
) -> tauri::Result<tauri::WebviewWindow> {
    let popup = format!("popup-{}", uuid::Uuid::new_v4());
    track_profile(&popup, profile);
    let nested_app = app.clone();
    let nested_label = popup.clone();
    #[cfg(target_os = "macos")]
    unsafe {
        extern "C" {
            fn helios_popup_preferences(configuration: *mut std::ffi::c_void);
        }
        let configuration = &*features.opener().target_configuration;
        helios_popup_preferences(std::ptr::from_ref(configuration).cast_mut().cast());
    }
    let mut builder = WebviewWindowBuilder::new(app, &popup, WebviewUrl::External("about:blank".parse().unwrap()))
        .title(url.host_str().unwrap_or("Sign in"))
        .user_agent(user_agent())
        .devtools(false)
        .window_features(features)
        .on_navigation(navigation_guard(app))
        .on_permission_request(permission_handler(app, opener.to_owned(), profile.to_owned()))
        .on_download(download_handler(app, opener.to_owned()))
        .on_document_title_changed(move |window, title| {
            let _ = window.set_title(&title);
        })
        .on_new_window(move |url, _| {
            // A popup's own new windows load inside it.
            if allowed(&url, nested_app.config().build.dev_url.as_ref()) {
                if let Some(view) = nested_app.get_webview(&nested_label) {
                    let _ = view.navigate(url);
                }
            }
            NewWindowResponse::Deny
        });
    // On macOS the opener's configuration already carries its data store.
    if let Some(store) = browser_profiles::data_store(profile) {
        builder = builder.data_store_identifier(store);
    } else {
        builder = builder.incognito(true);
    }
    let window = builder.build()?;
    if let Some(view) = app.get_webview(&popup) {
        apply_theme(&view);
    }
    Ok(window)
}

fn attach(
    app: &AppHandle,
    window: &tauri::Window,
    label: String,
    url: Url,
    bounds: Bounds,
    navigate: bool,
    cutouts: Vec<Cutout>,
    profile: String,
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

    let load_app = app.clone();
    let load_label = label.clone();
    // Install the macOS load observer before the first real navigation.
    #[cfg(target_os = "macos")]
    let initial = Url::parse("about:blank").unwrap();
    #[cfg(not(target_os = "macos"))]
    let initial = url;
    let store = browser_profiles::data_store(&profile);
    track_profile(&label, &profile);
    let mut view = WebviewBuilder::new(label.clone(), WebviewUrl::External(initial))
        .incognito(store.is_none())
        .user_agent(user_agent())
        .initialization_script(STOP_BOUNCE)
        .on_page_load(move |view, _| {
            let _ = load_app.emit_to(view.window().label(), "browser-load", &load_label);
        })
        .on_navigation(navigation_guard(app))
        .on_permission_request(permission_handler(app, label.clone(), profile.clone()))
        .on_download(download_handler(app, label.clone()))
        .on_new_window(popup_handler(app, label, profile));
    if let Some(store) = store {
        view = view.data_store_identifier(store);
    }

    let view = window
        .add_child(view, rect.position, rect.size)
        .map_err(|error| error.to_string())?;
    if let Err(error) = layout_preview(&view, Some(bounds), cutouts) {
        let _ = view.close();
        return Err(error);
    }
    apply_theme(&view);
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
    #[cfg(target_os = "macos")]
    Found(bool),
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
            profile,
        } => {
            let profile = browser_profiles::profile_key(profile.as_deref())?;
            hide_window_previews(&app, window.label(), Some(&label));
            attach(
                &app,
                &window,
                label,
                destination(&app, &url)?,
                bounds,
                navigate,
                cutouts,
                profile,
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
        #[cfg(target_os = "macos")]
        Action::HardReload => view.with_webview(|platform| unsafe {
            extern "C" {
                fn helios_preview_reload_origin(view: *mut std::ffi::c_void);
            }
            helios_preview_reload_origin(platform.inner());
        }),
        #[cfg(target_os = "macos")]
        Action::Appearance { dark } => view.with_webview(move |platform| unsafe {
            extern "C" {
                fn helios_preview_appearance(view: *mut std::ffi::c_void, follow: bool, dark: bool);
            }
            let value = dark.unwrap_or_else(|| DARK.load(std::sync::atomic::Ordering::Relaxed));
            helios_preview_appearance(platform.inner(), dark.is_none(), value);
        }),
        Action::Zoom { percent } => {
            if !(25..=500).contains(&percent) {
                return Err("Page zoom must be between 25% and 500%.".into());
            }
            view.set_zoom(f64::from(percent) / 100.0)
        }
        #[cfg(target_os = "macos")]
        Action::Screenshot { destination } => {
            return tools::capture(&view, destination).await;
        }
        #[cfg(target_os = "macos")]
        Action::Find { query, backwards } => {
            let found = tools::find(&view, query, backwards).await?;
            return Ok(Some(Response::Found(found)));
        }
        #[cfg(target_os = "macos")]
        Action::Inspect => {
            extern "C" {
                fn helios_preview_inspect(view: *mut std::ffi::c_void) -> bool;
            }
            let (tx, mut rx) = tauri::async_runtime::channel(1);
            view.with_webview(move |platform| {
                let _ = tx.try_send(unsafe { helios_preview_inspect(platform.inner()) });
            }).map_err(|error| error.to_string())?;
            if rx.recv().await != Some(true) {
                return Err("Web Inspector is unavailable for this preview.".into());
            }
            return Ok(None);
        }
        Action::Retry => {
            let failed = current_location(&view)
                .await?
                .failed_url
                .filter(|url| !url.is_empty())
                .ok_or("Enter the address again to retry.")?;
            view.navigate(destination(&app, &failed)?)
        }
        Action::Close => {
            if let Ok(mut views) = profile_views().lock() {
                views.remove(&label);
            }
            view.close()
        }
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

/// Shows a finished browser download in Finder. Only files in the Downloads folder qualify.
#[tauri::command]
pub fn browser_reveal_download(app: AppHandle, path: String) -> Result<(), String> {
    let downloads = app
        .path()
        .download_dir()
        .and_then(|dir| dir.canonicalize().map_err(Into::into))
        .map_err(|error| error.to_string())?;
    let path = std::path::Path::new(&path)
        .canonicalize()
        .map_err(|_| "The download is no longer in the Downloads folder.")?;
    if !path.starts_with(&downloads) {
        return Err("The download is no longer in the Downloads folder.".into());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("/usr/bin/open")
            .arg("-R")
            .arg(&path)
            .spawn()
            .map(|_| ())
            .map_err(|error| error.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        open::that_detached(path.parent().unwrap_or(&downloads)).map_err(|error| error.to_string())
    }
}
