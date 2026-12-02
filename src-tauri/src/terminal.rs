use std::{
    collections::{HashSet, VecDeque},
    env,
    io::{Read, Write},
    path::Path,
    sync::{Arc, Mutex},
    thread,
};

#[cfg(not(unix))]
use std::collections::HashMap;

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use tauri::{ipc::Channel, AppHandle, Manager};

use crate::session_key;

#[cfg(unix)]
#[path = "terminal_worker.rs"]
pub(crate) mod worker;

type Sink = Box<dyn Fn(&TerminalEvent) -> bool + Send>;

const REPLAY_BYTES: usize = 256 * 1024;

#[derive(Default)]
pub struct Terminals(Mutex<TerminalRegistry>);

#[derive(Default)]
struct TerminalRegistry {
    #[cfg(not(unix))]
    sessions: HashMap<String, Arc<Terminal>>,
    deleted: HashSet<String>,
}

struct Terminal {
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
    output: Arc<Mutex<Output>>,
    #[cfg(unix)]
    shell_pid: Arc<Mutex<Option<i32>>>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

#[derive(Default)]
struct Output {
    history: VecDeque<u8>,
    delivered: usize,
    owner: u64,
    channel: Option<Sink>,
    exit: Option<TerminalEvent>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum TerminalEvent {
    Data { bytes: Vec<u8>, replay: bool },
    Exit { code: Option<u32> },
}

#[derive(Deserialize, Serialize, Copy, Clone)]
pub struct Size {
    cols: u16,
    rows: u16,
}

impl Size {
    fn pty(self) -> Result<PtySize, String> {
        if !(1..=1000).contains(&self.cols) || !(1..=1000).contains(&self.rows) {
            return Err("Invalid terminal dimensions.".into());
        }
        Ok(PtySize {
            cols: self.cols,
            rows: self.rows,
            pixel_width: 0,
            pixel_height: 0,
        })
    }
}

impl Terminal {
    fn start(directory: &Path, size: PtySize) -> Result<Self, String> {
        if !directory.is_absolute() || !directory.is_dir() {
            return Err("The project folder is unavailable.".into());
        }
        #[cfg(windows)]
        let shell = env::var_os("COMSPEC").unwrap_or_else(|| "cmd.exe".into());
        #[cfg(not(windows))]
        let shell = env::var_os("SHELL")
            .filter(|shell| !shell.is_empty())
            .unwrap_or_else(|| "/bin/sh".into());

        let mut command = CommandBuilder::new(shell);
        #[cfg(not(windows))]
        command.arg("-l");
        command.cwd(directory);
        command.env("TERM", "xterm-256color");
        command.env("COLORTERM", "truecolor");
        #[cfg(target_os = "macos")]
        if env::var_os("CLICOLOR").is_none() && env::var_os("NO_COLOR").is_none() {
            command.env("CLICOLOR", "1");
        }

        let pair = native_pty_system()
            .openpty(size)
            .map_err(|error| error.to_string())?;
        let mut reader = pair
            .master
            .try_clone_reader()
            .map_err(|error| error.to_string())?;
        let writer = pair
            .master
            .take_writer()
            .map_err(|error| error.to_string())?;
        let mut child = pair
            .slave
            .spawn_command(command)
            .map_err(|error| error.to_string())?;
        let mut killer = child.clone_killer();
        #[cfg(unix)]
        let shell_pid = Arc::new(Mutex::new(child.process_id().map(|pid| pid as i32)));
        #[cfg(unix)]
        let exit_pid = Arc::clone(&shell_pid);
        drop(pair.slave);

        let output = Arc::new(Mutex::new(Output::default()));
        let stream = output.clone();
        if let Err(error) = thread::Builder::new()
            .name("helios-pty".into())
            .spawn(move || {
                let mut buffer = [0; 8192];
                loop {
                    let bytes = match reader.read(&mut buffer) {
                        Ok(0) => break,
                        Ok(count) => &buffer[..count],
                        Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                        Err(_) => break,
                    };
                    let Ok(mut output) = stream.lock() else { break };
                    let remove = (output.history.len() + bytes.len()).saturating_sub(REPLAY_BYTES);
                    output.history.drain(..remove);
                    output.history.extend(bytes);
                    output.delivered = output.delivered.saturating_sub(remove);
                    if output.send(TerminalEvent::Data {
                        bytes: bytes.to_vec(),
                        replay: false,
                    }) {
                        output.delivered = output.history.len();
                    }
                }

                #[cfg(unix)]
                if let Some(pid) = *exit_pid.lock().unwrap() {
                    // Jobs with redirected output can outlive the shell's tty.
                    // Clean them up while its session leader is still unreaped.
                    let _ = worker::end_session(pid);
                }
                #[cfg(unix)]
                let code = loop {
                    // Release the PID lock between polls so an explicit close can
                    // still terminate a shell that closed its own tty and kept running.
                    let mut pid = exit_pid.lock().unwrap();
                    match child.try_wait() {
                        Ok(None) => {
                            drop(pid);
                            thread::sleep(std::time::Duration::from_millis(100));
                        }
                        status => {
                            *pid = None;
                            break status.ok().flatten().map(|s| s.exit_code());
                        }
                    }
                };
                #[cfg(not(unix))]
                let code = child.wait().ok().map(|status| status.exit_code());
                let result = TerminalEvent::Exit { code };
                if let Ok(mut output) = stream.lock() {
                    output.exit = Some(result.clone());
                    output.send(result);
                }
            })
        {
            let _ = killer.kill();
            return Err(error.to_string());
        }

        Ok(Self {
            master: Mutex::new(pair.master),
            writer: Mutex::new(writer),
            output,
            #[cfg(unix)]
            shell_pid,
            killer,
        })
    }

    fn attach(&self, owner: u64, size: PtySize, channel: Sink) -> Result<(), String> {
        let mut output = self.output.lock().map_err(|error| error.to_string())?;
        if owner <= output.owner {
            return Err("Terminal ownership changed.".into());
        }

        if output.exit.is_none() {
            self.resize(size)?;
        }
        output.owner = owner;
        output.channel = Some(channel);
        let previous: Vec<_> = output
            .history
            .iter()
            .take(output.delivered)
            .copied()
            .collect();
        let unread: Vec<_> = output
            .history
            .iter()
            .skip(output.delivered)
            .copied()
            .collect();
        if !previous.is_empty() {
            output.send(TerminalEvent::Data {
                bytes: previous,
                replay: true,
            });
        }
        if !unread.is_empty()
            && output.send(TerminalEvent::Data {
                bytes: unread,
                replay: false,
            })
        {
            output.delivered = output.history.len();
        }
        if let Some(exit) = output.exit.clone() {
            output.send(exit);
        }
        Ok(())
    }

    fn resize(&self, size: PtySize) -> Result<(), String> {
        self.master
            .lock()
            .map_err(|error| error.to_string())?
            .resize(size)
            .map_err(|error| error.to_string())
    }
}

impl Drop for Terminal {
    fn drop(&mut self) {
        if !self.output.lock().is_ok_and(|output| output.exit.is_some()) {
            let _ = self.killer.kill();
        }
    }
}

impl Output {
    fn send(&mut self, event: TerminalEvent) -> bool {
        let sent = self.channel.as_ref().is_some_and(|channel| channel(&event));
        if !sent {
            self.channel = None;
        }
        sent
    }
}

impl Terminals {
    pub fn shutdown(&self) {
        #[cfg(unix)]
        worker::close_all();
        #[cfg(not(unix))]
        if let Ok(mut terminals) = self.0.lock() {
            terminals.sessions.clear();
        }
    }
}

/// Asks the hub to end the shells it opened on connected devices. Best effort: a hub that is
/// not running has nothing to close.
pub fn close_device_terminals(port: u16, token: &str) {
    use std::{
        io::{Read, Write},
        net::{SocketAddr, TcpStream},
        time::Duration,
    };
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_secs(1)) else {
        return;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(9)));
    let request = format!(
        "POST /devices/terminal/close-all HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{{}}"
    );
    if stream.write_all(request.as_bytes()).is_ok() {
        let _ = stream.read_to_end(&mut Vec::new());
    }
}

#[tauri::command]
pub async fn terminal_attach(
    app: AppHandle,
    session_id: String,
    directory: String,
    owner: u64,
    size: Size,
    output: Channel<TerminalEvent>,
) -> Result<(), String> {
    session_key(&session_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Terminals>();
        let terminals = state.0.lock().map_err(|error| error.to_string())?;
        if terminals.deleted.contains(&session_id) {
            return Err("Terminal was closed.".into());
        }
        #[cfg(unix)]
        {
            worker::attach(
                &session_id,
                directory,
                owner,
                size,
                output,
            )
        }
        #[cfg(not(unix))]
        {
            let mut terminals = terminals;
            let size = size.pty()?;
            let terminal = match terminals.sessions.entry(session_id) {
                std::collections::hash_map::Entry::Occupied(entry) => entry.into_mut(),
                std::collections::hash_map::Entry::Vacant(entry) => {
                    entry.insert(Arc::new(Terminal::start(Path::new(&directory), size)?))
                }
            };
            terminal.attach(
                owner,
                size,
                Box::new(move |event| output.send(event.clone()).is_ok()),
            )
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn terminal_discard(app: AppHandle, session_id: String) -> Result<(), String> {
    session_key(&session_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Terminals>();
        let mut terminals = state.0.lock().map_err(|error| error.to_string())?;
        #[cfg(unix)]
        worker::control(&session_id, None, TerminalAction::Close)?;
        #[cfg(not(unix))]
        terminals.sessions.remove(&session_id);
        // A pending attach for this deleted chat must not create a new shell.
        terminals.deleted.insert(session_id);
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TerminalAction {
    Write { bytes: Vec<u8> },
    Resize { size: Size },
    Detach,
    Close,
}

#[tauri::command]
pub async fn terminal_status(session_id: String, owner: u64) -> Result<bool, String> {
    session_key(&session_id)?;
    #[cfg(unix)]
    return tauri::async_runtime::spawn_blocking(move || worker::status(&session_id, owner))
        .await.map_err(|error| error.to_string())?;
    #[cfg(not(unix))]
    { let _ = owner; Err("Terminal job status is unavailable on this computer".into()) }
}

#[tauri::command]
pub async fn terminal_control(
    app: AppHandle,
    session_id: String,
    owner: u64,
    action: TerminalAction,
) -> Result<(), String> {
    session_key(&session_id)?;
    tauri::async_runtime::spawn_blocking(move || {
        #[cfg(unix)]
        {
            let _ = app;
            worker::control(&session_id, Some(owner), action)
        }
        #[cfg(not(unix))]
        {
            let state = app.state::<Terminals>();
            let mut terminals = state.0.lock().map_err(|error| error.to_string())?;
            let Some(terminal) = terminals.sessions.get(&session_id).cloned() else {
                return Ok(());
            };
            if terminal.control(Some(owner), action)? {
                terminals.sessions.remove(&session_id);
            }
            Ok(())
        }
    })
    .await
    .map_err(|error| error.to_string())?
}

impl Terminal {
    fn control(&self, owner: Option<u64>, action: TerminalAction) -> Result<bool, String> {
        let mut output = self.output.lock().map_err(|e| e.to_string())?;
        if owner.is_some_and(|owner| owner != output.owner) {
            return if matches!(action, TerminalAction::Detach) {
                Ok(false)
            } else {
                Err("Terminal ownership changed.".into())
            };
        }
        match action {
            TerminalAction::Detach => output.channel = None,
            TerminalAction::Close => return Ok(true),
            TerminalAction::Write { bytes } if output.exit.is_none() => {
                if bytes.len() > 1024 * 1024 {
                    return Err("Terminal paste exceeds 1 MB.".into());
                }
                drop(output);
                self.writer
                    .lock()
                    .map_err(|e| e.to_string())?
                    .write_all(&bytes)
                    .map_err(|e| e.to_string())?;
            }
            TerminalAction::Resize { size } if output.exit.is_none() => self.resize(size.pty()?)?,
            _ => {}
        }
        Ok(false)
    }
}
