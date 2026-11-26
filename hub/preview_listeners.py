import json
import os


def listeners():
    sockets = {}
    for family in ("tcp", "tcp6"):
        try:
            table = open(f"/proc/net/{family}")
        except FileNotFoundError:
            continue
        with table:
            next(table)
            for line in table:
                fields = line.split()
                address, port = fields[1].split(":")
                if fields[3] != "0A" or int(fields[7]) != os.geteuid():
                    continue
                if family == "tcp" and address in ("00000000", "0100007F"):
                    sockets[fields[9]] = (int(port, 16), "127.0.0.1")
                if family == "tcp6" and address in ("0" * 32, "0" * 24 + "01000000"):
                    sockets[fields[9]] = (int(port, 16), "::1")
    processes = []
    ports = []
    for entry in os.scandir("/proc"):
        if not entry.name.isdecimal():
            continue
        try:
            if entry.stat().st_uid != os.geteuid():
                continue
            with open(f"{entry.path}/stat", errors="replace") as stat:
                _, tail = stat.read().rsplit(")", 1)
            fields = tail.split()
            pid = int(entry.name)
            identity = fields[19]
            processes.append([pid, int(fields[1]), int(fields[3]), identity])
            if not sockets:
                continue
            found = set()
            for fd in os.scandir(f"{entry.path}/fd"):
                try:
                    destination = os.readlink(fd.path)
                except OSError:
                    continue
                address = sockets.get(destination[8:-1]) if destination.startswith("socket:[") else None
                if address:
                    found.add(address)
            if found:
                cwd = os.readlink(f"{entry.path}/cwd")
                with open(f"{entry.path}/stat", errors="replace") as stat:
                    if stat.read().rsplit(")", 1)[1].split()[19] != identity:
                        continue
                for port, address in found:
                    ports.append(dict(pid=pid, port=port, address=address, cwd=cwd, identity=identity))
        except (OSError, IndexError, ValueError):
            continue
    return dict(processes=processes, ports=ports)


print(json.dumps(listeners()))
