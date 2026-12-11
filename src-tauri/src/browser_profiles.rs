// Browser profiles: each profile is a persistent WebKit data store, and each keeps its own
// remembered site permissions. A tab without a profile browses privately.
use std::{
    collections::BTreeMap,
    fs,
    sync::{Mutex, OnceLock},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

/// Site decisions for one profile: origin → capability → allowed.
type Decisions = BTreeMap<String, BTreeMap<String, bool>>;

#[derive(Clone, Default, Deserialize, Serialize)]
struct Store {
    profiles: BTreeMap<String, Decisions>,
}

/// Private tabs share one in-memory set of decisions for this app session.
pub const PRIVATE: &str = "private";

fn store() -> &'static Mutex<Option<Store>> {
    static STORE: OnceLock<Mutex<Option<Store>>> = OnceLock::new();
    STORE.get_or_init(|| Mutex::new(None))
}

fn store_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|error| error.to_string())?
        .join("browser-permissions.json"))
}

fn with_store<T>(app: &AppHandle, f: impl FnOnce(&mut Store) -> T) -> Result<T, String> {
    let mut guard = store().lock().map_err(|_| "Browser permissions are unavailable.")?;
    if guard.is_none() {
        let saved = store_path(app)
            .ok()
            .and_then(|path| fs::read_to_string(path).ok())
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        *guard = Some(saved);
    }
    Ok(f(guard.as_mut().unwrap()))
}

/// Applies a change, saving it first unless it touches only private decisions, so a failed
/// write leaves the remembered decisions unchanged.
fn change(app: &AppHandle, profile: &str, f: impl FnOnce(&mut Store)) -> Result<(), String> {
    let mut next = with_store(app, |store| store.clone())?;
    f(&mut next);
    if profile != PRIVATE {
        save(app, &next)?;
    }
    with_store(app, |store| *store = next)
}

fn save(app: &AppHandle, store: &Store) -> Result<(), String> {
    let path = store_path(app)?;
    let persistent: BTreeMap<_, _> = store
        .profiles
        .iter()
        .filter(|(profile, _)| profile.as_str() != PRIVATE)
        .collect();
    let text = serde_json::to_string(&serde_json::json!({ "profiles": persistent }))
        .map_err(|error| error.to_string())?;
    let root = path.parent().ok_or("Invalid settings folder.")?;
    fs::create_dir_all(root).map_err(|error| error.to_string())?;
    let tmp = root.join(format!("browser-permissions-{}.tmp", uuid::Uuid::new_v4()));
    let result = fs::write(&tmp, text).and_then(|_| fs::rename(&tmp, &path));
    if let Err(error) = result {
        let _ = fs::remove_file(tmp);
        return Err(error.to_string());
    }
    Ok(())
}

/// A profile is a UUID naming its WebKit data store, or `private`.
pub fn profile_key(profile: Option<&str>) -> Result<String, String> {
    match profile {
        None | Some(PRIVATE) => Ok(PRIVATE.into()),
        // WebKit rejects the nil identifier.
        Some(id) => uuid::Uuid::parse_str(id)
            .ok()
            .filter(|id| !id.is_nil())
            .map(|id| id.hyphenated().to_string())
            .ok_or_else(|| "Invalid browser profile.".into()),
    }
}

/// The WebKit data store for a profile, when persistent profiles are supported here.
pub fn data_store(profile: &str) -> Option<[u8; 16]> {
    if profile == PRIVATE || !profiles_supported() {
        return None;
    }
    uuid::Uuid::parse_str(profile).ok().map(|id| *id.as_bytes())
}

/// Separate persistent stores need WKWebsiteDataStore(forIdentifier:), macOS 14 and later.
/// Older systems would fall back to the Helios app's own store, so those tabs stay private.
pub fn profiles_supported() -> bool {
    #[cfg(target_os = "macos")]
    {
        extern "C" {
            fn helios_browser_profiles_supported() -> bool;
        }
        unsafe { helios_browser_profiles_supported() }
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}

pub fn capability(kind: &tauri::webview::PermissionKind) -> Option<&'static str> {
    use tauri::webview::PermissionKind;
    match kind {
        PermissionKind::Camera => Some("camera"),
        PermissionKind::Microphone => Some("microphone"),
        _ => None,
    }
}

pub fn decision(app: &AppHandle, profile: &str, origin: &str, capability: &str) -> Option<bool> {
    with_store(app, |store| {
        store
            .profiles
            .get(profile)
            .and_then(|sites| sites.get(origin))
            .and_then(|site| site.get(capability))
            .copied()
    })
    .ok()
    .flatten()
}

fn checked_origin(origin: &str) -> Result<String, String> {
    let url = tauri::Url::parse(origin).map_err(|_| "Invalid site.")?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err("Invalid site.".into());
    }
    Ok(url.origin().ascii_serialization())
}

#[derive(Serialize)]
pub struct SitePermission {
    origin: String,
    decisions: BTreeMap<String, bool>,
}

#[tauri::command]
pub fn browser_permission_decide(
    app: AppHandle,
    profile: Option<String>,
    origin: String,
    capability: String,
    allow: bool,
    reload: Option<String>,
) -> Result<(), String> {
    let profile = profile_key(profile.as_deref())?;
    let origin = checked_origin(&origin)?;
    if !matches!(capability.as_str(), "camera" | "microphone") {
        return Err("Unsupported site permission.".into());
    }
    change(&app, &profile.clone(), |store| {
        store
            .profiles
            .entry(profile)
            .or_default()
            .entry(origin)
            .or_default()
            .insert(capability, allow);
    })?;
    // Reload the page that asked, a tab or a popup, so it can ask again.
    if allow {
        if let Some(view) = reload
            .filter(|label| label.starts_with("preview-") || label.starts_with("popup-"))
            .and_then(|label| app.get_webview(&label))
        {
            view.reload().map_err(|error| error.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn browser_permissions(app: AppHandle, profile: String) -> Result<Vec<SitePermission>, String> {
    let profile = profile_key(Some(&profile))?;
    with_store(&app, |store| {
        store
            .profiles
            .get(&profile)
            .map(|sites| {
                sites
                    .iter()
                    .map(|(origin, decisions)| SitePermission {
                        origin: origin.clone(),
                        decisions: decisions.clone(),
                    })
                    .collect()
            })
            .unwrap_or_default()
    })
}

#[tauri::command]
pub fn browser_permission_forget(
    app: AppHandle,
    profile: String,
    origin: Option<String>,
) -> Result<(), String> {
    let profile = profile_key(Some(&profile))?;
    let origin = origin.map(|origin| checked_origin(&origin)).transpose()?;
    change(&app, &profile.clone(), |store| match origin {
        Some(origin) => {
            if let Some(sites) = store.profiles.get_mut(&profile) {
                sites.remove(&origin);
            }
        }
        None => {
            store.profiles.remove(&profile);
        }
    })
}

#[tauri::command]
pub fn browser_profiles_supported() -> bool {
    profiles_supported()
}

/// Erases cookies, storage, and caches in a profile's data store. Open pages stay open.
#[tauri::command]
pub async fn browser_profile_clear(profile: String) -> Result<(), String> {
    let profile = profile_key(Some(&profile))?;
    clear_store(&profile).await
}

/// Closes every page using the profile, erases its data store, then removes the store and its
/// site decisions. The renderer drops the profile only after this succeeds.
#[tauri::command]
pub async fn browser_profile_delete(app: AppHandle, profile: String) -> Result<(), String> {
    let profile = profile_key(Some(&profile))?;
    if profile == PRIVATE {
        return Err("Private browsing has no profile to delete.".into());
    }
    for label in crate::browser::close_profile_views(&app, &profile) {
        // Wait for each view to leave so WebKit releases the store.
        for _ in 0..50 {
            if app.get_webview(&label).is_none() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(20)).await;
        }
    }
    clear_store(&profile).await?;
    if let Some(store) = data_store(&profile) {
        app.remove_data_store(store)
            .await
            .map_err(|error| format!("The profile’s data was erased, but its store is still in use: {error}"))?;
    }
    change(&app, &profile.clone(), |store| {
        store.profiles.remove(&profile);
    })
}

async fn clear_store(profile: &str) -> Result<(), String> {
    let Some(store) = data_store(profile) else {
        return Ok(());
    };
    #[cfg(target_os = "macos")]
    {
        use std::ffi::{c_char, c_void, CStr};
        type Sender = tauri::async_runtime::Sender<Result<(), String>>;
        extern "C" {
            fn helios_browser_clear_store(
                identifier: *const u8,
                context: *mut c_void,
                complete: unsafe extern "C" fn(*mut c_void, *const c_char),
            );
        }
        unsafe extern "C" fn complete(context: *mut c_void, error: *const c_char) {
            let sender = Box::from_raw(context.cast::<Sender>());
            let result = if error.is_null() {
                Ok(())
            } else {
                Err(CStr::from_ptr(error).to_string_lossy().into_owned())
            };
            let _ = sender.try_send(result);
        }
        let (sender, mut receiver) = tauri::async_runtime::channel(1);
        unsafe {
            helios_browser_clear_store(
                store.as_ptr(),
                Box::into_raw(Box::new(sender)).cast(),
                complete,
            );
        }
        receiver
            .recv()
            .await
            .unwrap_or_else(|| Err("Browser data could not be cleared.".into()))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = store;
        Ok(())
    }
}

/// Search suggestions for text typed in the address bar, from the chosen engine. The renderer asks
/// only when the person turned them on, and never for private tabs.
#[tauri::command]
pub async fn browser_search_suggestions(engine: String, query: String) -> Result<Vec<String>, String> {
    let query = query.trim();
    if query.is_empty() || query.chars().count() > 200 {
        return Ok(Vec::new());
    }
    let mut url = match engine.as_str() {
        "google" => tauri::Url::parse("https://suggestqueries.google.com/complete/search?client=firefox"),
        "duckduckgo" => tauri::Url::parse("https://duckduckgo.com/ac/?type=list"),
        _ => return Err("Unsupported search engine.".into()),
    }
    .map_err(|error| error.to_string())?;
    url.query_pairs_mut().append_pair("q", query);
    let body = fetch(url.as_str()).await?;
    Ok(parse_suggestions(&body))
}

/// Both engines answer `[query, [suggestion, ...]]`.
fn parse_suggestions(body: &[u8]) -> Vec<String> {
    let Ok(serde_json::Value::Array(parts)) = serde_json::from_slice(body) else {
        return Vec::new();
    };
    let Some(serde_json::Value::Array(list)) = parts.get(1) else {
        return Vec::new();
    };
    list.iter()
        .filter_map(|item| item.as_str())
        .map(|item| item.trim().chars().take(200).collect::<String>())
        .filter(|item| !item.is_empty())
        .take(5)
        .collect()
}

#[cfg(target_os = "macos")]
async fn fetch(url: &str) -> Result<Vec<u8>, String> {
    use std::ffi::{c_char, c_void, CString};
    type Sender = tauri::async_runtime::Sender<Option<Vec<u8>>>;
    extern "C" {
        fn helios_browser_fetch_suggestions(
            url: *const c_char,
            context: *mut c_void,
            complete: unsafe extern "C" fn(*mut c_void, *const c_char, usize),
        );
    }
    unsafe extern "C" fn complete(context: *mut c_void, data: *const c_char, length: usize) {
        let sender = Box::from_raw(context.cast::<Sender>());
        let body = (!data.is_null()).then(|| std::slice::from_raw_parts(data.cast::<u8>(), length).to_vec());
        let _ = sender.try_send(body);
    }
    let url = CString::new(url).map_err(|_| "Invalid address.")?;
    let (sender, mut receiver) = tauri::async_runtime::channel(1);
    unsafe {
        helios_browser_fetch_suggestions(url.as_ptr(), Box::into_raw(Box::new(sender)).cast(), complete);
    }
    receiver
        .recv()
        .await
        .flatten()
        .ok_or_else(|| "Search suggestions are unavailable.".into())
}

#[cfg(not(target_os = "macos"))]
async fn fetch(_url: &str) -> Result<Vec<u8>, String> {
    Err("Search suggestions are available on macOS.".into())
}
