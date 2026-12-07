use serde_json::Value;
use std::time::{Duration, Instant};
use tauri::{async_runtime, AppHandle, Manager, Webview};

const SCRIPT: &str = include_str!("preview_pick.js");
const LIMIT: usize = 65_536;

async fn run(view: &Webview, script: &str) -> Result<Value, String> {
    let (tx, mut rx) = async_runtime::channel(1);
    view.eval_with_callback(script, move |result| {
        let _ = tx.try_send(result);
    })
    .map_err(|error| error.to_string())?;
    let raw = rx.recv().await.ok_or("The preview closed.")?;
    if raw.len() > LIMIT {
        return Err("The page returned too much data.".into());
    }
    serde_json::from_str(&raw).map_err(|error| error.to_string())
}

/// Lets the person click an element in a browser page and returns the page's description of it.
/// The page runs the picker, so its answer is untrusted evidence that the renderer validates.
/// Returns null when picking was cancelled.
#[tauri::command]
pub async fn browser_pick(
    app: AppHandle,
    session_id: String,
    cancel: bool,
) -> Result<Option<Value>, String> {
    let label = format!("preview-{}", crate::session_key(&session_id)?);
    let view = app
        .get_webview(&label)
        .ok_or("The preview is no longer open.")?;
    if cancel {
        run(&view, "globalThis[Symbol.for('helios.pick')]?.cancel?.() ?? null").await?;
        return Ok(None);
    }
    let token = format!(
        "{:x}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|error| error.to_string())?
            .as_nanos()
    );
    let started = run(&view, &SCRIPT.replace("__TOKEN__", &token)).await?;
    if started.get("started") != Some(&Value::Bool(true)) {
        return Err("The preview could not start element picking.".into());
    }
    let poll = format!(
        "(() => {{ const pick = globalThis[Symbol.for('helios.pick')]; return !pick || pick.token !== '{token}' ? {{ error: 'The preview navigated while picking.' }} : pick.done ? pick.result : {{ pending: true }} }})()"
    );
    let deadline = Instant::now() + Duration::from_secs(65);
    while Instant::now() < deadline {
        pause(Duration::from_millis(200)).await;
        let state = run(&view, &poll).await?;
        if state.get("pending") == Some(&Value::Bool(true)) {
            continue;
        }
        if let Some(error) = state.get("error").and_then(Value::as_str) {
            return Err(error.chars().take(200).collect());
        }
        if state.get("cancelled") == Some(&Value::Bool(true)) {
            return Ok(None);
        }
        return Ok(Some(state));
    }
    let _ = run(
        &view,
        &format!(
            "(() => {{ const pick = globalThis[Symbol.for('helios.pick')]; if (pick && pick.token === '{token}') pick.cancel?.(); return true }})()"
        ),
    )
    .await;
    Err("Element picking timed out.".into())
}

/// The desktop has no async timer, so the wait runs on the blocking pool.
async fn pause(duration: Duration) {
    let _ = async_runtime::spawn_blocking(move || std::thread::sleep(duration)).await;
}
