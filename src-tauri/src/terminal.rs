use std::{
    collections::{HashMap, HashSet, VecDeque},
    env,
    io::{Read, Write},
    path::Path,
    sync::{Arc, Mutex},
    thread,
};

use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::{Deserialize, Serialize};
use tauri::{ipc::Channel, AppHandle, Manager};

use crate::session_key;

const REPLAY_BYTES: usize = 256 * 1024;

#[derive(Default)]
pub struct Terminals(Mutex<TerminalRegistry>);

#[derive(Default)]
struct TerminalRegistry {
    sessions: HashMap<String, Arc<Terminal>>,
    deleted: HashSet<String>,
}

struct Terminal {
    master: Mutex<Box<dyn MasterPty + Send>>,
    writer: Mutex<Box<dyn Write + Send>>,
    output: Arc<Mutex<Output>>,
    killer: Box<dyn ChildKiller + Send + Sync>,
}

#[derive(Default)]
struct Output {
    history: VecDeque<u8>,
    delivered: usize,
    owner: u64,
    channel: Option<Channel<TerminalEvent>>,
    exit: Option<TerminalEvent>,
}

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum TerminalEvent {
    Data { bytes: Vec<u8>, replay: bool },
    Exit { code: Option<u32> },
}

#[derive(Deserialize, Copy, Clone)]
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

                let result = TerminalEvent::Exit {
                    code: child.wait().ok().map(|status| status.exit_code()),
                };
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
            killer,
        })
    }

    fn attach(
        &self,
        owner: u64,
        size: PtySize,
        channel: Channel<TerminalEvent>,
    ) -> Result<(), String> {
        let mut output = self.output.lock().map_err(|error| error.to_string())?;
        if owner <= output.owner {
            return Ok(());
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
        let sent = self
            .channel
            .as_ref()
            .is_some_and(|channel| channel.send(event).is_ok());
        if !sent {
            self.channel = None;
        }
        sent
    }
}

impl Terminals {
    pub fn shutdown(&self) {
        if let Ok(mut terminals) = self.0.lock() {
            terminals.sessions.clear();
        }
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
        let mut terminals = state.0.lock().map_err(|error| error.to_string())?;
        let size = size.pty()?;
        if terminals.deleted.contains(&session_id) {
            return Ok(());
        }
        let terminal = match terminals.sessions.entry(session_id) {
            std::collections::hash_map::Entry::Occupied(entry) => entry.into_mut(),
            std::collections::hash_map::Entry::Vacant(entry) => {
                entry.insert(Arc::new(Terminal::start(Path::new(&directory), size)?))
            }
        };
        terminal.attach(owner, size, output)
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
        let terminal = terminals.sessions.remove(&session_id);
        // A pending attach for this deleted chat must not create a new shell.
        terminals.deleted.insert(session_id);
        drop(terminals);
        drop(terminal);
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TerminalAction {
    Write { bytes: Vec<u8> },
    Resize { size: Size },
    Detach,
    Close,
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
        let state = app.state::<Terminals>();
        let mut terminals = state.0.lock().map_err(|error| error.to_string())?;
        let Some(terminal) = terminals.sessions.get(&session_id).cloned() else {
            return Ok(());
        };
        let mut output = terminal.output.lock().map_err(|error| error.to_string())?;
        if output.owner != owner {
            return Ok(());
        }

        match action {
            TerminalAction::Detach => {
                output.channel = None;
            }
            TerminalAction::Close => {
                drop(output);
                terminals.sessions.remove(&session_id);
            }
            TerminalAction::Write { bytes } => {
                if output.exit.is_some() {
                    return Ok(());
                }
                if bytes.len() > 1024 * 1024 {
                    return Err("Terminal paste exceeds 1 MB.".into());
                }
                drop(output);
                drop(terminals);
                terminal
                    .writer
                    .lock()
                    .map_err(|error| error.to_string())?
                    .write_all(&bytes)
                    .map_err(|error| error.to_string())?;
            }
            TerminalAction::Resize { size } => {
                if output.exit.is_none() {
                    terminal.resize(size.pty()?)?;
                }
            }
        }
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
}
