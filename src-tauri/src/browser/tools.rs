use std::ffi::{c_char, c_void, CStr, CString};
use tauri::{async_runtime, Webview};

pub(super) fn supported() -> bool {
    extern "C" {
        fn helios_modern_page_tools() -> bool;
    }
    unsafe { helios_modern_page_tools() }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
#[repr(i32)]
pub enum Destination {
    Copy,
    Save,
    Attach,
}

pub(super) async fn capture(
    view: &Webview,
    destination: Destination,
) -> Result<Option<super::Response>, String> {
    type Sender = async_runtime::Sender<Result<Option<String>, String>>;
    extern "C" {
        fn helios_preview_capture(
            view: *mut c_void,
            destination: i32,
            context: *mut c_void,
            complete: unsafe extern "C" fn(*mut c_void, *const c_char, *const c_char),
        );
    }
    unsafe extern "C" fn complete(
        context: *mut c_void,
        value: *const c_char,
        error: *const c_char,
    ) {
        let sender = Box::from_raw(context.cast::<Sender>());
        let result = if error.is_null() {
            Ok((!value.is_null()).then(|| CStr::from_ptr(value).to_string_lossy().into_owned()))
        } else {
            Err(CStr::from_ptr(error).to_string_lossy().into_owned())
        };
        let _ = sender.try_send(result);
    }
    let (sender, mut receiver): (Sender, _) = async_runtime::channel(1);
    view.with_webview(move |platform| unsafe {
        helios_preview_capture(
            platform.inner(),
            destination as i32,
            Box::into_raw(Box::new(sender)).cast(),
            complete,
        );
    })
    .map_err(|error| error.to_string())?;
    let value = receiver.recv().await.ok_or("The preview closed.")??;
    Ok(value.map(super::Response::Snapshot))
}

pub(super) async fn find(view: &Webview, query: String, backwards: bool) -> Result<bool, String> {
    type Sender = async_runtime::Sender<i32>;
    extern "C" {
        fn helios_preview_find(
            view: *mut c_void,
            query: *const c_char,
            backwards: bool,
            context: *mut c_void,
            complete: unsafe extern "C" fn(*mut c_void, i32),
        );
    }
    unsafe extern "C" fn complete(context: *mut c_void, result: i32) {
        let sender = Box::from_raw(context.cast::<Sender>());
        let _ = sender.try_send(result);
    }
    let query = CString::new(query).map_err(|_| "Invalid search text.")?;
    let (sender, mut receiver): (Sender, _) = async_runtime::channel(1);
    view.with_webview(move |platform| unsafe {
        helios_preview_find(
            platform.inner(),
            query.as_ptr(),
            backwards,
            Box::into_raw(Box::new(sender)).cast(),
            complete,
        );
    })
    .map_err(|error| error.to_string())?;
    match receiver.recv().await {
        Some(0) => Ok(false),
        Some(1) => Ok(true),
        _ => Err("Find is unavailable on this page.".into()),
    }
}
