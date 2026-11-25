import os
import signal
import time


def process_info(pid):
    try:
        with open(f"/proc/{pid}/stat", errors="replace") as source:
            fields = source.read().rsplit(")", 1)[1].split()
        return fields[0], int(fields[1]), int(fields[3]), int(fields[19])
    except (FileNotFoundError, ProcessLookupError):
        return None
    except PermissionError:
        raise RuntimeError(f"Linux denied access to process {pid} metadata for UID {os.geteuid()}. Helios could not verify which jobs belong to the terminal.") from None


def signal_denied(pid):
    try:
        with open(f"/proc/{pid}/status", errors="replace") as source:
            uid = next(line.split()[2] for line in source if line.startswith("Uid:"))
    except (OSError, StopIteration):
        uid = None
    job = f"process {pid}" + (f" (effective UID {uid})" if uid is not None else "")
    return (f"Linux refused to let the Helios SSH account (UID {os.geteuid()}) stop {job}. "
            "Stop the job from an account that owns it, then close the terminal.")


def stop_terminal_session(leader):
    # A foreground job and background jobs may each have their own process group.
    # Recheck session and start time immediately before signaling each process.
    # Check permission before hanging up the shell, so a denied job stays reachable.
    for sig in (0, signal.SIGHUP, signal.SIGKILL, None):
        members = []
        for entry in os.listdir("/proc"):
            if entry.isdecimal():
                pid = int(entry)
                info = process_info(pid)
                if info and info[0] != "Z" and info[2] == leader:
                    members.append((pid, info[3]))
        if not members:
            return
        if sig is None:
            raise RuntimeError("A terminal process is still running. Inspect it before updating.")
        for pid, start in members:
            info = process_info(pid)
            if info and info[2:] == (leader, start):
                try:
                    os.kill(pid, sig)
                except ProcessLookupError:
                    pass
                except PermissionError:
                    raise RuntimeError(signal_denied(pid)) from None
        if sig:
            time.sleep(0.2)
