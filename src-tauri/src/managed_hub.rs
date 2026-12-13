use crate::background_hub::{Bundle, Connection};
use std::sync::Mutex;

#[cfg(target_os = "macos")]
pub const MANAGED_HUB_PORT: &str = "1422";

#[derive(Default)]
pub struct ManagedHub {
    pub background: Mutex<Option<Connection>>,
    #[cfg(target_os = "macos")]
    child: Mutex<Option<RunningHub>>,
}

#[cfg(target_os = "macos")]
struct RunningHub {
    child: std::process::Child,
    token: String,
}

#[cfg(target_os = "macos")]
impl RunningHub {
    fn stop(&mut self) {
        drop(self.child.stdin.take());
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while std::time::Instant::now() < deadline {
            if matches!(self.child.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl ManagedHub {
    pub fn has_child(&self) -> bool {
        #[cfg(target_os = "macos")]
        return self.child.lock().is_ok_and(|child| child.is_some());
        #[cfg(not(target_os = "macos"))]
        false
    }

    /// The port and token of the hub this desktop talks to: the bundled one, or the dev hub.
    pub fn endpoint(&self, app: &tauri::AppHandle) -> Option<(u16, String)> {
        use tauri::Manager;
        if let Some(connection) = self.background.lock().ok()?.as_ref() {
            return Some((connection.port, connection.token.clone()));
        }
        #[cfg(target_os = "macos")]
        if let Some(running) = self.child.lock().ok()?.as_ref() {
            return Some((MANAGED_HUB_PORT.parse().ok()?, running.token.clone()));
        }
        if !tauri::is_dev() {
            return None;
        }
        let home = app.path().home_dir().ok()?;
        let token = std::fs::read_to_string(home.join(".helios/hub-dev/.env.helios-dev")).ok()?;
        let port = std::env::var("HELIOS_HUB_PORT")
            .ok()
            .and_then(|port| port.parse().ok())
            .unwrap_or(1421);
        Some((port, token.trim().to_owned()))
    }

    pub fn stop(&self) {
        #[cfg(target_os = "macos")]
        if let Ok(mut child) = self.child.lock() {
            if let Some(mut running) = child.take() {
                running.stop();
            }
        }
    }

    #[cfg(target_os = "macos")]
    pub fn start_child(&self, app: &tauri::AppHandle) -> Result<String, String> {
        use std::io::{BufRead, BufReader};
        use std::process::{Command, Stdio};
        use std::time::Duration;
        use tauri::Manager;

        let mut current = self
            .child
            .lock()
            .map_err(|_| "Hub supervisor unavailable")?;
        if let Some(running) = current.as_mut() {
            if matches!(running.child.try_wait(), Ok(None)) {
                return Ok(running.token.clone());
            }
        }
        let resources = app
            .path()
            .resource_dir()
            .map_err(|error| error.to_string())?;
        let executable = std::env::current_exe()
            .map_err(|error| error.to_string())?
            .with_file_name("helios-node");
        let token = format!(
            "{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        );
        let data_dir = app
            .path()
            .home_dir()
            .map_err(|error| error.to_string())?
            .join(".helios/hub");
        let mut command = Command::new(executable);
        if let Some(release) = Bundle::new(app)?.release() {
            command.env("HELIOS_HUB_RELEASE", release);
        }
        let child = command
            .arg(resources.join("managed-hub/hub/server.js"))
            .arg("--data-dir")
            .arg(data_dir)
            .current_dir(resources)
            .env_remove("HELIOS_DEVICE")
            .env_remove("HELIOS_DEVICE_RELEASE")
            .env_remove("HELIOS_DEVICE_CONNECTION")
            .env_remove("NODE_OPTIONS")
            .env("HELIOS_DESKTOP_MANAGED", "1")
            .env("HELIOS_HUB_PORT", MANAGED_HUB_PORT)
            .env("HELIOS_HUB_TOKEN", &token)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|error| format!("Could not start the bundled Helios hub. {error}"))?;
        let mut running = RunningHub {
            child,
            token: token.clone(),
        };
        let stdout = running.child.stdout.take().expect("hub stdout pipe");
        let (send, receive) = std::sync::mpsc::sync_channel(1);
        std::thread::spawn(move || {
            let mut send = Some(send);
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if matches!(line.as_str(), "HELIOS_HUB_READY" | "HELIOS_HUB_PORT_IN_USE")
                    || line.starts_with("HELIOS_HUB_UPGRADE_BLOCKED ")
                {
                    if let Some(send) = send.take() {
                        let _ = send.send(line);
                    }
                }
            }
        });
        match receive.recv_timeout(Duration::from_secs(15)).as_deref() {
            Ok("HELIOS_HUB_READY") => {
                *current = Some(running);
                Ok(token)
            }
            Ok("HELIOS_HUB_PORT_IN_USE") => {
                running.stop();
                Err(format!("Port {MANAGED_HUB_PORT} is already in use. Stop the process using it and retry."))
            }
            Ok(message) if message.starts_with("HELIOS_HUB_UPGRADE_BLOCKED ") => {
                running.stop();
                Err(message
                    .trim_start_matches("HELIOS_HUB_UPGRADE_BLOCKED ")
                    .into())
            }
            _ => {
                running.stop();
                Err("The bundled hub could not start. Quit other Helios instances using the same data directory and retry.".into())
            }
        }
    }
}
