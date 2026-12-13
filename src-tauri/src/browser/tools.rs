use std::ffi::{c_char, c_void, CString};
use tauri::{async_runtime, Webview};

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
    let (sender, mut receiver) = async_runtime::channel(1);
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
