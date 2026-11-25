use serde::{Deserialize, Serialize};
use tauri::{
    webview::{DownloadEvent, NewWindowResponse, PermissionResponse, WebviewBuilder},
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Url, Webview, WebviewUrl,
};

use crate::session_key;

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

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    Attach {
        url: String,
        bounds: Bounds,
        #[serde(default)]
        navigate: bool,
    },
    Navigate {
        url: String,
    },
    Layout {
        bounds: Option<Bounds>,
    },
    Back,
    Forward,
    Reload,
    OpenExternal,
    Location,
    Close,
}

#[derive(Clone, Deserialize, Serialize)]
struct PageDetails {
    url: String,
    title: String,
    favicon: Option<String>,
}

fn report_page(app: AppHandle, view: &Webview, session_id: String, url: String) {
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
        let _ = app.emit_to("main", "browser-page", (&session_id, page));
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

#[tauri::command]
pub fn open_codex_thread(id: String) -> Result<(), String> {
    let id = uuid::Uuid::parse_str(&id).map_err(|_| "Invalid Codex thread ID")?;
    open::that(format!("codex://threads/{id}")).map_err(|error| error.to_string())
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
    label: String,
    url: Url,
    rect: Rect,
    navigate: bool,
) -> Result<Webview, String> {
    if let Some(view) = app.get_webview(&label) {
        if navigate {
            view.navigate(url).map_err(|error| error.to_string())?;
        }
        view.set_bounds(rect).map_err(|error| error.to_string())?;
        view.show().map_err(|error| error.to_string())?;
        return Ok(view);
    }

    let dev = app.config().build.dev_url.clone();
    let popup_app = app.clone();
    let popup_label = label.clone();
    let view = WebviewBuilder::new(label, WebviewUrl::External(url))
        .incognito(true)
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

    let window = app
        .get_window("main")
        .ok_or("The workspace window is unavailable.")?;
    window
        .add_child(view, rect.position, rect.size)
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "macos")]
async fn current_url(view: &Webview) -> Result<Option<Url>, String> {
    use std::ffi::{c_char, c_void, CStr};

    extern "C" {
        fn helios_preview_copy_url(view: *mut c_void) -> *mut c_char;
    }

    let (sender, mut receiver) = tauri::async_runtime::channel(1);
    // Wry 0.57 unwraps WKWebView.URL, which can be nil during the first navigation.
    view.with_webview(move |platform| {
        let url = unsafe {
            let bytes = helios_preview_copy_url(platform.inner());
            if bytes.is_null() {
                Ok(None)
            } else {
                let url = CStr::from_ptr(bytes)
                    .to_str()
                    .map_err(|error| error.to_string())
                    .and_then(|url| Url::parse(url).map_err(|error| error.to_string()));
                libc::free(bytes.cast());
                url.map(Some)
            }
        };
        let _ = sender.try_send(url);
    })
    .map_err(|error| error.to_string())?;
    receiver.recv().await.unwrap_or(Ok(None))
}

#[cfg(not(target_os = "macos"))]
async fn current_url(view: &Webview) -> Result<Option<Url>, String> {
    view.url().map(Some).map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn browser_control(
    app: AppHandle,
    session_id: String,
    action: Action,
) -> Result<Option<String>, String> {
    let label = format!("preview-{}", session_key(&session_id)?);
    let action = match action {
        Action::Attach {
            url,
            bounds,
            navigate,
        } => {
            attach(
                &app,
                label,
                destination(&app, &url)?,
                bounds.rect()?,
                navigate,
            )?;
            return Ok(None);
        }
        action => action,
    };
    let Some(view) = app.get_webview(&label) else {
        return Ok(None);
    };
    let result = match action {
        Action::Navigate { url } => view.navigate(destination(&app, &url)?),
        Action::Layout {
            bounds: Some(bounds),
        } => view.set_bounds(bounds.rect()?).and_then(|_| view.show()),
        Action::Layout { bounds: None } => view.hide(),
        Action::Back => view.eval("window.history.back()"),
        Action::Forward => view.eval("window.history.forward()"),
        Action::Reload => view.reload(),
        Action::Close => view.close(),
        Action::Location => {
            let Some(url) = current_url(&view).await? else {
                return Ok(None);
            };
            if !allowed(&url, app.config().build.dev_url.as_ref()) {
                return Ok(None);
            }
            let url = url.to_string();
            report_page(app, &view, session_id, url.clone());
            return Ok(Some(url));
        }
        Action::OpenExternal => {
            let url = current_url(&view)
                .await?
                .ok_or("The preview has no page yet.")?;
            open_external_url(app, url.into()).await?;
            return Ok(None);
        }
        Action::Attach { .. } => unreachable!(),
    };
    result.map_err(|error| error.to_string())?;
    Ok(None)
}
