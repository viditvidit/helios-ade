use crate::background_hub::Connection;
#[cfg(target_os = "macos")]
use std::sync::Condvar;
use std::sync::Mutex;

#[cfg(target_os = "macos")]
pub const MANAGED_HUB_PORT: &str = "1422";

/// The bundled Node executable, named for what Activity Monitor shows. Matches `serviceName` in hub/hubAgent.ts.
pub const SERVICE_NAME: &str = "helios background service";

#[derive(Default)]
pub struct ManagedHub {
    pub background: Mutex<Option<Connection>>,
    #[cfg(target_os = "macos")]
    inner: Mutex<HubInner>,
    #[cfg(target_os = "macos")]
    ready: Condvar,
}

#[cfg(target_os = "macos")]
#[derive(Default)]
struct HubInner {
    state: HubState,
    attempt: u64,
    /// Most recent start failure `(attempt, message, delivered)`.
    /// A renderer request joining or arriving after a failed pre-start sees it once; Retry starts fresh.
    last_error: Option<(u64, String, bool)>,
    stopping: bool,
}

#[cfg(target_os = "macos")]
#[derive(Default)]
enum HubState {
    #[default]
    Idle,
    /// `child` is recorded as soon as `spawn()` returns so `stop()` can terminate an in-flight launch.
    Starting { child: Option<RunningHub> },
    Running(RunningHub),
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
    /// Whether this desktop owns a hub child, including one that is still starting.
    pub fn has_child(&self) -> bool {
        #[cfg(target_os = "macos")]
        return self.inner.lock().is_ok_and(|inner| !matches!(inner.state, HubState::Idle));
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
        if let HubState::Running(ref running) = self.inner.lock().ok()?.state {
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

    #[cfg(target_os = "macos")]
    pub fn prestart(&self, app: tauri::AppHandle) {
        std::thread::spawn(move || {
            let _ = crate::background_hub::connect(&app, false);
        });
    }

    pub fn stop(&self) {
        #[cfg(target_os = "macos")]
        {
            let child = {
                let Ok(mut inner) = self.inner.lock() else {
                    return;
                };
                inner.stopping = true;
                while matches!(inner.state, HubState::Starting { child: None }) {
                    match self.ready.wait(inner) {
                        Ok(guard) => inner = guard,
                        Err(_) => return,
                    }
                }
                let child = match std::mem::take(&mut inner.state) {
                    HubState::Running(running) => Some(running),
                    HubState::Starting { child } => child,
                    HubState::Idle => None,
                };
                self.ready.notify_all();
                child
            };
            if let Some(mut running) = child {
                running.stop();
            }
        }
    }

    #[cfg(target_os = "macos")]
    pub fn ensure_started(&self, app: &tauri::AppHandle, consume_error: bool) -> Result<String, String> {
        let attempt = {
            let mut inner = self.inner.lock().map_err(|_| "Hub supervisor unavailable")?;
            if inner.stopping {
                return Err("Helios is quitting.".into());
            }
            if let HubState::Running(ref mut running) = inner.state {
                if matches!(running.child.try_wait(), Ok(None)) {
                    return Ok(running.token.clone());
                }
                inner.state = HubState::Idle;
            }
            if matches!(inner.state, HubState::Starting { .. }) {
                let joined = inner.attempt;
                while matches!(inner.state, HubState::Starting { .. }) && inner.attempt == joined {
                    inner = self.ready.wait(inner).map_err(|_| "Hub supervisor unavailable")?;
                }
                if inner.stopping {
                    return Err("Helios is quitting.".into());
                }
                if let HubState::Running(ref mut running) = inner.state {
                    if matches!(running.child.try_wait(), Ok(None)) {
                        return Ok(running.token.clone());
                    }
                }
                if let Some((failed_attempt, ref message, ref mut delivered)) = inner.last_error {
                    if failed_attempt == joined {
                        if consume_error {
                            *delivered = true;
                        }
                        return Err(message.clone());
                    }
                }
                return Err("The bundled hub could not start. Quit other Helios instances using the same data directory and retry.".into());
            }
            if consume_error {
                if let Some((_, ref message, ref mut delivered)) = inner.last_error {
                    if !*delivered {
                        *delivered = true;
                        return Err(message.clone());
                    }
                }
            }
            inner.last_error = None;
            inner.attempt += 1;
            inner.state = HubState::Starting { child: None };
            inner.attempt
        };
        self.run_start(app, attempt, consume_error)
    }

    #[cfg(target_os = "macos")]
    fn finish_error(&self, attempt: u64, error: String, consume_error: bool) -> Result<String, String> {
        let child = {
            let Ok(mut inner) = self.inner.lock() else {
                return Err(error);
            };
            let child = match std::mem::take(&mut inner.state) {
                HubState::Starting { child } => child,
                other => {
                    inner.state = other;
                    None
                }
            };
            if !inner.stopping {
                inner.last_error = Some((attempt, error.clone(), consume_error));
            }
            self.ready.notify_all();
            child
        };
        if let Some(mut running) = child {
            running.stop();
        }
        Err(error)
    }

    #[cfg(target_os = "macos")]
    fn run_start(&self, app: &tauri::AppHandle, attempt: u64, consume_error: bool) -> Result<String, String> {
        use std::io::{BufRead, BufReader};
        use std::process::{Command, Stdio};
        use std::time::Duration;
        use tauri::Manager;

        let resources = match app.path().resource_dir() {
            Ok(dir) => dir,
            Err(error) => return self.finish_error(attempt, error.to_string(), consume_error),
        };
        let executable = match std::env::current_exe() {
            Ok(exe) => exe.with_file_name(SERVICE_NAME),
            Err(error) => return self.finish_error(attempt, error.to_string(), consume_error),
        };
        let token = format!(
            "{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        );
        let data_dir = match app.path().home_dir() {
            Ok(home) => home.join(".helios/hub"),
            Err(error) => return self.finish_error(attempt, error.to_string(), consume_error),
        };
        let mut command = Command::new(executable);
        if let Some(release) = crate::background_hub::Bundle::new(app).ok().and_then(|bundle| bundle.release()) {
            command.env("HELIOS_HUB_RELEASE", release);
        }
        let mut child = match command
            .arg("--import")
            .arg(resources.join("managed-hub/hub/loginPath.js"))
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
        {
            Ok(child) => child,
            Err(error) => {
                return self.finish_error(
                    attempt,
                    format!("Could not start the bundled Helios hub. {error}"),
                    consume_error,
                )
            }
        };
        let stdout = child.stdout.take().expect("hub stdout pipe");
        let running = RunningHub {
            child,
            token: token.clone(),
        };
        {
            let mut inner = self.inner.lock().map_err(|_| "Hub supervisor unavailable")?;
            inner.state = HubState::Starting { child: Some(running) };
            self.ready.notify_all();
            if inner.stopping {
                return Err("Helios is quitting.".into());
            }
        }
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
                let mut inner = self.inner.lock().map_err(|_| "Hub supervisor unavailable")?;
                let child = match std::mem::take(&mut inner.state) {
                    HubState::Starting { child } => child,
                    other => {
                        inner.state = other;
                        None
                    }
                };
                if inner.stopping {
                    self.ready.notify_all();
                    drop(inner);
                    if let Some(mut running) = child {
                        running.stop();
                    }
                    return Err("Helios is quitting.".into());
                }
                if let Some(running) = child {
                    inner.state = HubState::Running(running);
                    inner.last_error = None;
                    self.ready.notify_all();
                    Ok(token)
                } else {
                    self.ready.notify_all();
                    Err("Helios is quitting.".into())
                }
            }
            Ok("HELIOS_HUB_PORT_IN_USE") => self.finish_error(
                attempt,
                format!("Port {MANAGED_HUB_PORT} is already in use. Stop the process using it and retry."),
                consume_error,
            ),
            Ok(message) if message.starts_with("HELIOS_HUB_UPGRADE_BLOCKED ") => self.finish_error(
                attempt,
                message.trim_start_matches("HELIOS_HUB_UPGRADE_BLOCKED ").into(),
                consume_error,
            ),
            _ => self.finish_error(
                attempt,
                "The bundled hub could not start. Quit other Helios instances using the same data directory and retry.".into(),
                consume_error,
            ),
        }
    }
}
