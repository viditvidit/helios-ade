# Executed on a paired Linux device by the SSH installer. Also supports releases
# that predate the terminal shutdown protocol.
import pathlib
import sys

release, data = map(pathlib.Path, sys.argv[1:])
server_args = [str(release / "hub/server.js"), "--data-dir", str(data)]
bridge_source = (release / "hub/remote_terminal.py").read_text()
helpers = release / "hub/terminal_processes.py"
if helpers.is_file():
    bridge_source = helpers.read_text() + "\n" + bridge_source


def args(pid):
    try:
        return pathlib.Path(f"/proc/{pid}/cmdline").read_bytes().decode(errors="replace").rstrip("\0").split("\0")
    except (FileNotFoundError, ProcessLookupError, PermissionError):
        return []


def children(parent):
    path = pathlib.Path(f"/proc/{parent}/task/{parent}/children")
    try:
        return [int(pid) for pid in path.read_text().split()]
    except FileNotFoundError:
        if pathlib.Path(f"/proc/{parent}").exists():
            raise
        return []


services = [int(pid) for pid in os.listdir("/proc") if pid.isdecimal()
            and args(pid)[1:] == server_args]
if len(services) != 1:
    raise RuntimeError("Could not identify this device's Helios service.")
service, = services
for bridge in children(service):
    command = args(bridge)
    if command[1:4] != ["-u", "-c", bridge_source]:
        continue
    for shell in children(bridge):
        info = process_info(shell)
        if info and info[1:3] == (bridge, shell):
            stop_terminal_session(shell)
