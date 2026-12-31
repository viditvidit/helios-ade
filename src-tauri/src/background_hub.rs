use crate::managed_hub::ManagedHub;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{fs, path::PathBuf, process::Command};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    pub enabled: bool,
    pub run_at_load: bool,
}

pub struct Bundle {
    source: PathBuf,
    data: PathBuf,
}

impl Bundle {
    pub fn new(app: &AppHandle) -> Result<Self, String> {
        if tauri::is_dev() || !cfg!(target_os = "macos") {
            return Err("Requires the packaged macOS app.".into());
        }
        Ok(Self {
            source: app
                .path()
                .resource_dir()
                .map_err(|e| e.to_string())?
                .join("managed-hub"),
            data: app
                .path()
                .home_dir()
                .map_err(|e| e.to_string())?
                .join(".helios/hub"),
        })
    }

    pub fn release(&self) -> Option<String> {
        fs::read_to_string(self.source.join("RELEASE"))
            .ok()
            .map(|s| s.trim().to_owned())
    }

    fn settings(&self) -> Result<Settings, String> {
        match fs::read(self.data.join("background.json")) {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| e.to_string()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Settings {
                enabled: true,
                run_at_load: true,
            }),
            Err(e) => Err(e.to_string()),
        }
    }

    fn save(&self, settings: &Settings) -> std::io::Result<()> {
        let tmp = self.data.join("background.json.tmp");
        fs::write(&tmp, serde_json::to_vec(settings)?)?;
        fs::rename(tmp, self.data.join("background.json"))
    }

    /// Kept apart from the settings so saving it never waits for a hub that is starting.
    pub fn save_keep_awake(&self, enabled: bool) -> std::io::Result<()> {
        fs::create_dir_all(&self.data)?;
        let tmp = self.data.join("keep-awake.json.tmp");
        fs::write(&tmp, json!({ "enabled": enabled }).to_string())?;
        fs::rename(tmp, self.data.join("keep-awake.json"))
    }

    fn cli(&self, action: &str, login: bool) -> Result<Value, String> {
        let node = std::env::current_exe()
            .map_err(|e| e.to_string())?
            .with_file_name(crate::managed_hub::SERVICE_NAME);
        let mut cmd = Command::new(&node);
        cmd.arg(self.source.join("hub/cli.js"))
            .env_remove("NODE_OPTIONS")
            .env_remove("HELIOS_DEVICE");
        if action == "command" {
            cmd.args(["cli", "install"]);
        } else {
            cmd.args(["hub", action]);
        }
        if matches!(action, "ensure" | "restart" | "install") {
            cmd.arg("--source")
                .arg(&self.source)
                .arg("--node")
                .arg(node);
        }
        if matches!(action, "ensure" | "install") {
            cmd.arg("--run-at-load").arg(login.to_string());
        }
        let output = cmd.arg("--json").output().map_err(|e| e.to_string())?;
        let result: Value = serde_json::from_slice(&output.stdout)
            .map_err(|_| "Invalid response from the Helios CLI")?;
        if !output.status.success() || result["ok"] == false {
            return Err(result["message"]
                .as_str()
                .unwrap_or("Helios CLI failed")
                .into());
        }
        Ok(result)
    }

    fn live_connection(&self) -> Option<Connection> {
        use std::io::{BufRead, BufReader, Write};
        use std::net::TcpStream;
        use std::time::Duration;
        let connection: Connection =
            serde_json::from_slice(&fs::read(self.data.join("connection.json")).ok()?).ok()?;
        // connection.json survives shutdown. Don't send its token to a reused port.
        #[cfg(target_os = "macos")]
        if connection.pid <= 0 || unsafe { libc::kill(connection.pid, 0) } != 0 {
            return None;
        }
        let timeout = Duration::from_secs(2);
        let mut socket =
            TcpStream::connect_timeout(&([127, 0, 0, 1], connection.port).into(), timeout).ok()?;
        socket.set_read_timeout(Some(timeout)).ok()?;
        socket.set_write_timeout(Some(timeout)).ok()?;
        write!(socket, "GET /hub/health HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAuthorization: Bearer {}\r\nConnection: close\r\n\r\n", connection.port, connection.token).ok()?;
        let status = BufReader::new(socket).lines().next()?.ok()?;
        (status.split_whitespace().nth(1) == Some("200")).then_some(connection)
    }

    fn connect(&self, login: bool) -> Result<Connection, String> {
        if let Some(connection) = self.live_connection() {
            return Ok(connection);
        }
        serde_json::from_value(self.cli("ensure", login)?).map_err(|e| e.to_string())
    }
}

#[derive(Deserialize, Serialize)]
pub struct Connection {
    #[serde(skip_serializing)]
    pid: i32,
    pub token: String,
    pub port: u16,
}

/// Connects to the background hub when enabled, otherwise starts a child. The launch-time start and the
/// workspace share this path, so neither starts a second hub.
pub fn connect(app: &AppHandle, consume_error: bool) -> Result<Value, String> {
    let bundle = Bundle::new(app)?;
    let hub = app.state::<ManagedHub>();
    let mut background = hub.background.lock().map_err(|_| "Hub supervisor unavailable")?;
    let settings = bundle.settings()?;
    if settings.enabled && !hub.has_child() {
        let connection = bundle.connect(settings.run_at_load)?;
        let result = json!(connection);
        *background = Some(connection);
        return Ok(result);
    }
    *background = None;
    drop(background);
    #[cfg(target_os = "macos")]
    return Ok(json!({
        "token": hub.ensure_started(app, consume_error)?,
        "port": crate::managed_hub::MANAGED_HUB_PORT.parse::<u16>().unwrap()
    }));
    #[cfg(not(target_os = "macos"))]
    {
        let _ = consume_error;
        Err("Requires the packaged macOS app.".into())
    }
}

#[tauri::command]
pub async fn managed_hub_token(app: AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || connect(&app, true))
        .await
        .map_err(|e| e.to_string())?
}

/// Settings → General → Background hub actions. They run the bundled `helios` CLI.
#[tauri::command]
pub async fn background_hub(app: AppHandle, action: String, value: Option<bool>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bundle = Bundle::new(&app)?;
        let hub = app.state::<ManagedHub>();
        let mut background = hub.background.lock().map_err(|_| "Hub supervisor unavailable")?;
        let mut settings = bundle.settings()?;
        let mut reconnect = false;
        match action.as_str() {
            "read" => (),
            "enabled" => {
                settings.enabled = value.ok_or("Missing preference")?;
                if !settings.enabled && !hub.has_child() {
                    if background.is_some() {
                        bundle.cli("stop", false)?;
                    }
                    bundle.cli("uninstall", false)?;
                    *background = None;
                    reconnect = true;
                }
                bundle.save(&settings).map_err(|e| e.to_string())?;
            }
            "login" if settings.enabled && !hub.has_child() => {
                settings.run_at_load = value.ok_or("Missing preference")?;
                // Only rewrites the LaunchAgent; the running hub keeps serving.
                bundle.cli("install", settings.run_at_load)?;
                bundle.save(&settings).map_err(|e| e.to_string())?;
            }
            "restart" | "stop" if settings.enabled && !hub.has_child() => {
                bundle.cli(&action, settings.run_at_load)?;
                *background = None;
                reconnect = action == "restart";
            }
            "logs" => open::that(bundle.data.join("logs/hub.log")).map_err(|e| e.to_string())?,
            "command" => return bundle.cli("command", false),
            _ => return Err("Background hub action unavailable.".into()),
        }
        if reconnect {
            // launchctl returns before the replacement has written its connection.
            if settings.enabled && (settings.run_at_load || action == "restart") {
                let deadline = std::time::Instant::now() + std::time::Duration::from_secs(15);
                while bundle.live_connection().is_none() && std::time::Instant::now() < deadline {
                    std::thread::sleep(std::time::Duration::from_millis(100));
                }
            }
            app.emit("hub-reconnect", ()).map_err(|e| e.to_string())?;
        }
        Ok(json!({"settings": settings, "bundledRelease": bundle.release(), "child": hub.has_child()}))
    }).await.map_err(|e| e.to_string())?
}
