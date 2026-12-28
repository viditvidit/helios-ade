// A detached copy of the desktop executable owns one PTY. The renderer may reconnect
// through its private socket without replacing the shell or replaying input.
use super::{Size, Terminal, TerminalAction, TerminalEvent};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, DirBuilder},
    io::{self, BufRead, BufReader, Write},
    os::fd::{AsRawFd, FromRawFd, OwnedFd},
    os::unix::{
        fs::{DirBuilderExt, MetadataExt},
        net::{UnixListener, UnixStream},
        process::CommandExt,
    },
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{mpsc, Arc, Mutex},
    thread,
    time::Duration,
};
use tauri::ipc::Channel;

#[derive(Serialize, Deserialize)]
enum Request {
    Attach {
        directory: String,
        owner: u64,
        size: Size,
    },
    Control {
        owner: Option<u64>,
        action: TerminalAction,
    },
    Status { owner: u64 },
}
#[derive(Serialize, Deserialize)]
enum Reply {
    Event(TerminalEvent),
    Done(Result<(), String>),
    Status(Result<bool, String>),
}

fn socket_root() -> io::Result<PathBuf> {
    // Keep sun_path below the macOS limit even with a long home directory.
    let uid = unsafe { libc::geteuid() };
    let profile = if cfg!(debug_assertions) { "d" } else { "a" };
    let root = PathBuf::from(format!("/tmp/ht-{uid}-{profile}"));
    match DirBuilder::new().mode(0o700).create(&root) {
        Err(e) if e.kind() != io::ErrorKind::AlreadyExists => return Err(e),
        _ => {}
    }
    let meta = fs::symlink_metadata(&root)?;
    if !meta.is_dir() || meta.uid() != uid || meta.mode() & 0o077 != 0 {
        return Err(io::Error::other(
            "Terminal socket directory is not private.",
        ));
    }
    Ok(root)
}

fn socket(id: &str) -> io::Result<PathBuf> {
    Ok(socket_root()?.join(id))
}

/// Ends every shell this profile's workers own, with its background jobs. Runs when the desktop
/// quits, and at launch to clear workers that a crashed or force-quit desktop left running.
pub(crate) fn close_all() {
    let Ok(entries) = socket_root().and_then(fs::read_dir) else {
        return;
    };
    let (done, finished) = std::sync::mpsc::channel();
    let mut count = 0;
    for id in entries
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter(|id| crate::session_key(id).is_ok())
    {
        count += 1;
        let done = done.clone();
        thread::spawn(move || {
            let _ = control(&id, None, TerminalAction::Close);
            let _ = done.send(());
        });
    }
    // A worker that does not answer must not keep the desktop from quitting.
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    for _ in 0..count {
        let Some(left) = deadline.checked_duration_since(std::time::Instant::now()) else {
            break;
        };
        if finished.recv_timeout(left).is_err() {
            break;
        }
    }
}

fn send(stream: &UnixStream, value: &impl Serialize) -> io::Result<()> {
    let mut bytes = serde_json::to_vec(value)?;
    bytes.push(b'\n');
    (&*stream).write_all(&bytes)
}

fn start(socket: &Path, environment: Vec<(String, String)>) -> io::Result<()> {
    let listener = UnixListener::bind(socket)?;
    let child = Command::new(std::env::current_exe()?)
        .arg("--terminal-worker")
        // The shell inherits these from its worker.
        .envs(environment)
        .stdin(Stdio::from(OwnedFd::from(listener)))
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn();
    match child {
        Ok(mut child) => {
            thread::spawn(move || {
                let _ = child.wait();
            });
            Ok(())
        }
        Err(error) => {
            let _ = fs::remove_file(socket);
            Err(error)
        }
    }
}

pub(super) fn attach(
    id: &str,
    directory: String,
    owner: u64,
    size: Size,
    output: Channel<TerminalEvent>,
    environment: impl FnOnce(&str) -> Result<Vec<(String, String)>, String>,
) -> Result<(), String> {
    let path = socket(id).map_err(|e| e.to_string())?;
    let stream = match UnixStream::connect(&path) {
        Ok(stream) => stream,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            start(&path, environment(&directory)?).map_err(|e| e.to_string())?;
            UnixStream::connect(path).map_err(|e| e.to_string())?
        }
        Err(e) => {
            return Err(format!(
                "Could not reattach this shell ({e}). Choose Restart to open a new shell."
            ))
        }
    };
    stream
        .set_write_timeout(Some(Duration::from_secs(5)))
        .map_err(|e| e.to_string())?;
    stream
        .set_read_timeout(Some(Duration::from_secs(15)))
        .map_err(|e| e.to_string())?;
    send(
        &stream,
        &Request::Attach {
            directory,
            owner,
            size,
        },
    )
    .map_err(|e| e.to_string())?;
    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    loop {
        line.clear();
        let read = reader.read_line(&mut line).map_err(|e| e.to_string())?;
        if read == 0 {
            break;
        }
        match serde_json::from_str::<Reply>(&line).map_err(|e| e.to_string())? {
            Reply::Done(result) => {
                result?;
                let _ = reader.get_ref().set_read_timeout(None);
                let lines = reader.lines();
                thread::spawn(move || {
                    for line in lines {
                        match decode(line) {
                            Ok(Reply::Event(event)) if output.send(event.clone()).is_ok() => {}
                            _ => break,
                        }
                    }
                });
                return Ok(());
            }
            Reply::Event(event) => output.send(event).map_err(|e| e.to_string())?,
            Reply::Status(_) => return Err("Unexpected terminal response.".into()),
        }
    }
    Err("Terminal worker disconnected.".into())
}

fn decode(line: io::Result<String>) -> Result<Reply, String> {
    serde_json::from_str(&line.map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

pub(super) fn control(id: &str, owner: Option<u64>, action: TerminalAction) -> Result<(), String> {
    let path = socket(id).map_err(|e| e.to_string())?;
    let stream = match UnixStream::connect(&path) {
        Ok(stream) => stream,
        Err(e)
            if matches!(action, TerminalAction::Close | TerminalAction::Detach)
                && e.kind() == io::ErrorKind::NotFound =>
        {
            return Ok(())
        }
        Err(e)
            if matches!(action, TerminalAction::Close)
                && e.kind() == io::ErrorKind::ConnectionRefused =>
        {
            return fs::remove_file(path).map_err(|e| e.to_string());
        }
        Err(e) => return Err(e.to_string()),
    };
    stream
        .set_write_timeout(Some(Duration::from_secs(5)))
        .map_err(|e| e.to_string())?;
    stream
        .set_read_timeout(Some(Duration::from_secs(15)))
        .map_err(|e| e.to_string())?;
    send(&stream, &Request::Control { owner, action }).map_err(|e| e.to_string())?;
    match decode(
        BufReader::new(stream)
            .lines()
            .next()
            .ok_or("Terminal worker disconnected.")?,
    )? {
        Reply::Done(result) => result,
        _ => Err("Unexpected terminal response.".into()),
    }
}

pub(super) fn status(id: &str, owner: u64) -> Result<bool, String> {
    let stream = UnixStream::connect(socket(id).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    stream.set_read_timeout(Some(Duration::from_secs(5))).map_err(|e| e.to_string())?;
    send(&stream, &Request::Status { owner }).map_err(|e| e.to_string())?;
    match decode(BufReader::new(stream).lines().next().ok_or("Terminal worker disconnected.")?)? {
        Reply::Status(result) => result,
        _ => Err("Unexpected terminal response.".into()),
    }
}

fn peer_closed(stream: &UnixStream) -> bool {
    let mut byte = 0u8;
    unsafe {
        libc::recv(
            stream.as_raw_fd(),
            (&mut byte as *mut u8).cast(),
            1,
            libc::MSG_PEEK | libc::MSG_DONTWAIT,
        ) == 0
    }
}

type WriteJob = (Arc<Terminal>, UnixStream, Option<u64>, Vec<u8>);

struct WorkerState {
    closed: bool,
    shell: Option<(String, Arc<Terminal>, mpsc::SyncSender<WriteJob>)>,
}

fn close_shell_session(terminal: &Terminal) -> Result<(), String> {
    if let Some(pid) = *terminal.shell_pid.lock().map_err(|e| e.to_string())? {
        end_session(pid)?;
    }
    Ok(())
}

pub(crate) fn serve() {
    // The desktop passes an already-bound Unix listener as stdin at spawn.
    let listener = unsafe { UnixListener::from_raw_fd(0) };
    let Some(path) = listener
        .local_addr()
        .ok()
        .and_then(|addr| addr.as_pathname().map(Path::to_owned))
    else {
        return;
    };
    // Do not pass the listener to the login shell.
    unsafe {
        libc::fcntl(0, libc::F_SETFD, libc::FD_CLOEXEC);
    }
    let state = Arc::new(Mutex::new(WorkerState {
        closed: false,
        shell: None,
    }));
    let init = Arc::new(Mutex::new(()));
    for incoming in listener.incoming() {
        let Ok(stream) = incoming else { break };
        let mut line = String::new();
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
        let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
        if BufReader::new(&stream).read_line(&mut line).is_err() {
            continue;
        }
        let Ok(request) = serde_json::from_str(&line) else {
            continue;
        };
        match request {
            Request::Status { owner } => {
                let state = Arc::clone(&state);
                thread::spawn(move || {
                    let result = (|| {
                        let terminal = state
                            .lock()
                            .map_err(|e| e.to_string())?
                            .shell
                            .as_ref()
                            .map(|(_, t, _)| Arc::clone(t))
                            .ok_or("Terminal unavailable")?;
                        let output = terminal.output.lock().map_err(|e| e.to_string())?;
                        if output.owner != owner || output.exit.is_some() {
                            return Err("Terminal owner unavailable".to_string());
                        }
                        drop(output);
                        let pid = terminal
                            .shell_pid
                            .lock()
                            .map_err(|e| e.to_string())?
                            .ok_or("Terminal unavailable")?;
                        let list = Command::new("/bin/ps")
                            .args(["-axo", "pid=,stat="])
                            .output()
                            .map_err(|e| e.to_string())?;
                        if !list.status.success() {
                            return Err("Could not inspect terminal jobs".to_string());
                        }
                        Ok(String::from_utf8_lossy(&list.stdout).lines().any(|line| {
                            let mut columns = line.split_whitespace();
                            let candidate = columns.next().and_then(|value| value.parse::<i32>().ok());
                            let state = columns.next().unwrap_or("Z");
                            candidate.is_some_and(|id| {
                                id != pid && !state.starts_with('Z') && unsafe { libc::getsid(id) } == pid
                            })
                        }))
                    })();
                    let _ = send(&stream, &Reply::Status(result));
                });
            }
            // Enqueue PTY writes in arrival order on a single writer thread so blocked writes never stall Close.
            Request::Control {
                owner,
                action: TerminalAction::Write { bytes },
            } => {
                let target = state
                    .lock()
                    .ok()
                    .and_then(|s| s.shell.as_ref().map(|(_, t, tx)| (Arc::clone(t), tx.clone())));
                let response = match target {
                    None => Ok(()),
                    Some((terminal, writer_tx)) => match terminal.check_write(owner, bytes.len()) {
                        Ok(true) => match writer_tx.try_send((terminal, stream, owner, bytes)) {
                            Ok(()) => continue,
                            Err(mpsc::TrySendError::Full((_, stream, _, _))) => {
                                let _ = send(
                                    &stream,
                                    &Reply::Done(Err("Terminal input buffer is full.".into())),
                                );
                                continue;
                            }
                            Err(mpsc::TrySendError::Disconnected((_, stream, _, _))) => {
                                let _ = send(
                                    &stream,
                                    &Reply::Done(Err("Terminal writer stopped.".into())),
                                );
                                continue;
                            }
                        },
                        Ok(false) => Ok(()),
                        Err(error) => Err(error),
                    },
                };
                let _ = send(&stream, &Reply::Done(response));
            }
            Request::Control {
                owner,
                action: TerminalAction::Close,
            } => {
                let (close, result) = (|| -> (bool, Result<(), String>) {
                    let mut guard = match state.lock() {
                        Ok(guard) => guard,
                        Err(e) => return (false, Err(e.to_string())),
                    };
                    let mut terminal = guard.shell.as_ref().map(|(_, t, _)| Arc::clone(t));
                    if !guard.closed {
                        if let Some(terminal) = &terminal {
                            if let Err(error) = terminal.control(owner, TerminalAction::Close) {
                                return (false, Err(error));
                            }
                        }
                    }
                    guard.closed = true;
                    drop(guard);
                    if terminal.is_none() {
                        // Wait for any in-flight shell launch to publish its terminal before closing.
                        if let Err(error) = init.lock() {
                            return (false, Err(error.to_string()));
                        }
                        terminal = match state.lock() {
                            Ok(guard) => guard.shell.as_ref().map(|(_, t, _)| Arc::clone(t)),
                            Err(error) => return (false, Err(error.to_string())),
                        };
                    }
                    let result = terminal.as_deref().map_or(Ok(()), close_shell_session);
                    (result.is_ok() || terminal.is_none(), result)
                })();
                if close {
                    let _ = fs::remove_file(&path);
                }
                let _ = send(&stream, &Reply::Done(result));
                if close {
                    break;
                }
            }
            Request::Control { owner, action } => {
                let state = Arc::clone(&state);
                thread::spawn(move || {
                    let result = (|| {
                        let terminal = state
                            .lock()
                            .map_err(|e| e.to_string())?
                            .shell
                            .as_ref()
                            .map(|(_, t, _)| Arc::clone(t));
                        if let Some(terminal) = terminal {
                            terminal.control(owner, action)?;
                        }
                        Ok(())
                    })();
                    let _ = send(&stream, &Reply::Done(result));
                });
            }
            Request::Attach {
                directory,
                size,
                owner,
            } => {
                let state = Arc::clone(&state);
                let init = Arc::clone(&init);
                let path = path.clone();
                thread::spawn(move || {
                    let mut attached: Option<Arc<Terminal>> = None;
                    let result = (|| -> Result<(), String> {
                        let size = size.pty()?;
                        let (root, terminal) = {
                            let _init = init.lock().map_err(|e| e.to_string())?;
                            let existing = {
                                let guard = state.lock().map_err(|e| e.to_string())?;
                                if guard.closed {
                                    return Err("Terminal closed.".into());
                                }
                                guard.shell.as_ref().map(|(r, t, _)| (r.clone(), Arc::clone(t)))
                            };
                            if let Some(pair) = existing {
                                pair
                            } else {
                                // Spawn the writer thread before launching the shell so nothing fallible sits between start and publish.
                                let (tx, rx) = mpsc::sync_channel::<WriteJob>(64);
                                thread::Builder::new()
                                    .name("helios-pty-write".into())
                                    .spawn(move || {
                                        for (writer, stream, owner, bytes) in rx {
                                            if peer_closed(&stream) {
                                                continue;
                                            }
                                            let result = match writer.check_write(owner, bytes.len()) {
                                                Ok(true) => writer.write_bytes(&bytes),
                                                Ok(false) => Ok(()),
                                                Err(error) => Err(error),
                                            };
                                            let _ = send(&stream, &Reply::Done(result));
                                        }
                                    })
                                    .map_err(|e| e.to_string())?;
                                let terminal = Arc::new(Terminal::start(Path::new(&directory), size)?);
                                let mut guard = state.lock().map_err(|e| e.to_string())?;
                                guard.shell = Some((directory.clone(), Arc::clone(&terminal), tx));
                                if guard.closed {
                                    return Err("Terminal closed.".into());
                                }
                                (directory.clone(), terminal)
                            }
                        };
                        if root != directory {
                            return Err("Terminal belongs to another checkout.".into());
                        }
                        attached = Some(Arc::clone(&terminal));
                        let channel = stream.try_clone().map_err(|e| e.to_string())?;
                        let _ = channel.set_write_timeout(Some(Duration::from_secs(10)));
                        terminal.attach(
                            owner,
                            size,
                            Box::new(move |event| send(&channel, &Reply::Event(event.clone())).is_ok()),
                        )
                    })();
                    let exit_empty = result.is_err()
                        && state.lock().is_ok_and(|guard| !guard.closed && guard.shell.is_none());
                    if exit_empty {
                        let _ = fs::remove_file(&path);
                    }
                    // Serialize the acknowledgment with streaming output on this connection.
                    let _output = attached.as_ref().and_then(|t| t.output.lock().ok());
                    let _ = send(&stream, &Reply::Done(result));
                    if exit_empty {
                        std::process::exit(0);
                    }
                });
            }
        }
    }
}

// Interactive jobs can have their own process groups. Match the shell's POSIX
// session, including background jobs, and keep the session leader unreaped.
pub(super) fn end_session(sid: i32) -> Result<(), String> {
    for signal in [Some(libc::SIGHUP), Some(libc::SIGKILL), None] {
        let list = Command::new("/bin/ps")
            .args(["-axo", "pid=,stat="])
            .output()
            .map_err(|e| e.to_string())?;
        if !list.status.success() {
            return Err("Could not identify the terminal's processes.".into());
        }
        let mut found = false;
        for line in String::from_utf8_lossy(&list.stdout).lines() {
            let mut columns = line.split_whitespace();
            let Some(pid) = columns.next().and_then(|value| value.parse::<i32>().ok()) else {
                continue;
            };
            if columns.next().is_some_and(|state| state.starts_with('Z'))
                || unsafe { libc::getsid(pid) } != sid
            {
                continue;
            }
            found = true;
            let Some(signal) = signal else {
                return Err("A terminal job is still stopping. Try closing the tab again.".into());
            };
            if unsafe { libc::kill(pid, signal) } < 0
                && io::Error::last_os_error().raw_os_error() != Some(libc::ESRCH)
            {
                return Err(io::Error::last_os_error().to_string());
            }
        }
        if !found {
            break;
        }
        thread::sleep(Duration::from_millis(150));
    }
    Ok(())
}
