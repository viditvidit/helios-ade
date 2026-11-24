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


def stop_terminal_session(leader):
    # A foreground job and background jobs may each have their own process group.
    # Recheck session and start time immediately before signaling each process.
    for sig in (signal.SIGHUP, signal.SIGKILL, None):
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
        time.sleep(0.2)
