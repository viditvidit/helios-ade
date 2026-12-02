// A detached copy of the desktop executable owns one PTY. The renderer may reconnect
// through its private socket without replacing the shell or replaying input.
use super::{Size, Terminal, TerminalAction, TerminalEvent};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, DirBuilder},
    io::{self, BufRead, BufReader, Write},
    os::fd::{FromRawFd, OwnedFd},
    os::unix::{
        fs::{DirBuilderExt, MetadataExt},
        net::{UnixListener, UnixStream},
        process::CommandExt,
    },
    path::{Path, PathBuf},
    process::{Command, Stdio},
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

fn start(socket: &Path) -> io::Result<()> {
    let listener = UnixListener::bind(socket)?;
    let child = Command::new(std::env::current_exe()?)
        .arg("--terminal-worker")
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
) -> Result<(), String> {
    let path = socket(id).map_err(|e| e.to_string())?;
    let stream = match UnixStream::connect(&path) {
        Ok(stream) => stream,
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            start(&path).map_err(|e| e.to_string())?;
            UnixStream::connect(path).map_err(|e| e.to_string())?
        }
        Err(e) => {
            return Err(format!(
                "Could not reattach this shell ({e}). Choose Restart to open a new shell."
            ))
        }
    };
    send(
        &stream,
        &Request::Attach {
            directory,
            owner,
            size,
        },
    )
    .map_err(|e| e.to_string())?;
    let mut lines = BufReader::new(stream).lines();
    for line in lines.by_ref() {
        match decode(line)? {
            Reply::Done(result) => {
                result?;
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
    let mut shell: Option<(String, Terminal)> = None;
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
        if let Request::Status { owner } = request {
            let result = (|| {
                let terminal = &shell.as_ref().ok_or("Terminal unavailable")?.1;
                let output = terminal.output.lock().map_err(|e| e.to_string())?;
                if output.owner != owner || output.exit.is_some() { return Err("Terminal owner unavailable".to_string()); }
                drop(output);
                let pid = terminal.shell_pid.lock().map_err(|e| e.to_string())?.ok_or("Terminal unavailable")?;
                let list = Command::new("/bin/ps").args(["-axo", "pid=,stat="]).output().map_err(|e| e.to_string())?;
                if !list.status.success() { return Err("Could not inspect terminal jobs".to_string()); }
                Ok(String::from_utf8_lossy(&list.stdout).lines().any(|line| {
                    let mut columns = line.split_whitespace();
                    let candidate = columns.next().and_then(|value| value.parse::<i32>().ok());
                    let state = columns.next().unwrap_or("Z");
                    candidate.is_some_and(|id| id != pid && !state.starts_with('Z') && unsafe { libc::getsid(id) } == pid)
                }))
            })();
            let _ = send(&stream, &Reply::Status(result));
            continue;
        }
        let mut close = false;
        let result = (|| -> Result<(), String> {
            match request {
                Request::Attach {
                    directory,
                    size,
                    owner,
                } => {
                    let size = size.pty()?;
                    if shell.is_none() {
                        shell = Some((
                            directory.clone(),
                            Terminal::start(Path::new(&directory), size)?,
                        ));
                    }
                    let (root, terminal) = shell.as_ref().unwrap();
                    if *root != directory {
                        return Err("Terminal belongs to another checkout.".into());
                    }
                    let channel = stream.try_clone().map_err(|e| e.to_string())?;
                    terminal.attach(
                        owner,
                        size,
                        Box::new(move |event| send(&channel, &Reply::Event(event.clone())).is_ok()),
                    )
                }
                Request::Control { owner, action } => {
                    if let Some((_, terminal)) = &shell {
                        close = terminal.control(owner, action)?;
                        if close {
                            if let Some(pid) =
                                *terminal.shell_pid.lock().map_err(|e| e.to_string())?
                            {
                                end_session(pid)?;
                            }
                        }
                    }
                    Ok(())
                }
                Request::Status { .. } => unreachable!(),
            }
        })();
        close = (close && result.is_ok()) || shell.is_none();
        if close {
            let _ = fs::remove_file(&path);
        }
        // Serialize the acknowledgment with streaming output on this connection.
        let _output = shell.as_ref().and_then(|(_, t)| t.output.lock().ok());
        let _ = send(&stream, &Reply::Done(result));
        if close {
            break;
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
