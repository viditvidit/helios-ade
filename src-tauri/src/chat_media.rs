use std::{fs::OpenOptions, io::Write, path::Path};
use tauri::{
    ipc::{InvokeBody, Request},
    AppHandle, Manager,
};

/// Saves media from a chat reply to the Downloads folder without replacing an existing file.
/// The bytes are the raw request body; the `name` header is a JSON string, since headers are ASCII.
// Async, so a long video is written off the main thread.
#[tauri::command]
pub async fn save_chat_media(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let parsed;
    let bytes: &[u8] = match request.body() {
        InvokeBody::Raw(bytes) => bytes,
        // Tauri's IPC fallback sends raw bytes as an array.
        InvokeBody::Json(value) => {
            parsed = serde_json::from_value::<Vec<u8>>(value.clone())
                .map_err(|_| "The file could not be read.")?;
            &parsed
        }
    };
    let name = request
        .headers()
        .get("name")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| serde_json::from_str::<String>(value).ok())
        .ok_or("The file has no name.")?;
    let name: String = name
        .chars()
        .map(|char| {
            if char.is_control() || "/\\:".contains(char) {
                '_'
            } else {
                char
            }
        })
        .collect();
    let name = Path::new(name.trim_start_matches('.'));
    let extension = name
        .extension()
        .and_then(|extension| extension.to_str())
        .filter(|extension| {
            [
                "png", "jpg", "jpeg", "gif", "webp", "mp4", "m4v", "mov", "webm",
            ]
            .contains(&extension.to_lowercase().as_str())
        })
        .ok_or("Only images and videos can be saved.")?;
    let stem = name
        .file_stem()
        .and_then(|stem| stem.to_str())
        .ok_or("The file has no name.")?;
    let folder = app
        .path()
        .download_dir()
        .map_err(|error| error.to_string())?;
    for copy in 1..1000 {
        let suffix = if copy == 1 {
            String::new()
        } else {
            format!(" {copy}")
        };
        let path = folder.join(format!("{stem}{suffix}.{extension}"));
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                if let Err(error) = file.write_all(bytes) {
                    let _ = std::fs::remove_file(&path);
                    return Err(error.to_string());
                }
                return Ok(path.to_string_lossy().into_owned());
            }
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error.to_string()),
        }
    }
    Err("Too many files with this name are in the Downloads folder.".into())
}
