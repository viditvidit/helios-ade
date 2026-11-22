"""Keep a real SQLite connection (and its transactions/locks) for older Node."""
import base64
import json
import os
import pathlib
import socket
import sqlite3
import sys


def encode(value):
    if isinstance(value, bytes):
        return {"$bytes": base64.b64encode(value).decode()}
    if isinstance(value, int) and abs(value) > 9007199254740991:
        return {"$integer": str(value)}
    if isinstance(value, dict):
        return {k: encode(v) for k, v in value.items()}
    if isinstance(value, list):
        return [encode(v) for v in value]
    return value


def decode(value):
    if "$bytes" in value:
        return base64.b64decode(value["$bytes"])
    if "$integer" in value:
        return int(value["$integer"])
    return value


if sys.argv[1] == "snapshot":
    uri = pathlib.Path(sys.argv[2]).resolve().as_uri() + "?mode=ro"
    with sqlite3.connect(uri, uri=True) as source, sqlite3.connect(sys.argv[3]) as destination:
        source.backup(destination)
elif sys.argv[1] == "request":
    with socket.socket(socket.AF_UNIX) as client:
        client.settimeout(10)
        client.connect(sys.argv[2])
        client.sendall(sys.stdin.buffer.read() + b"\n")
        sys.stdout.buffer.write(client.makefile("rb").readline())
else:
    directory, database, readonly = sys.argv[2:5]
    parent = os.getppid()
    try:
        uri = pathlib.Path(database).resolve().as_uri() + "?mode=ro" if readonly == "true" else database
        db = sqlite3.connect(uri, uri=readonly == "true", isolation_level=None, timeout=5)
        db.row_factory = sqlite3.Row
        with socket.socket(socket.AF_UNIX) as server:
            server.bind(os.path.join(directory, "socket"))
            server.listen(1)
            server.settimeout(1)
            pathlib.Path(directory, "ready").write_text("ready")
            running = True
            while running and os.getppid() == parent:
                try:
                    client, _ = server.accept()
                except socket.timeout:
                    continue
                with client:
                    client.settimeout(10)
                    try:
                        request = json.loads(client.makefile("rb").readline(), object_hook=decode)
                        operation = request["operation"]
                        result = None
                        if operation == "close":
                            db.close()
                            running = False
                        elif operation == "in_transaction":
                            result = db.in_transaction
                        elif operation == "exec":
                            # executescript() commits implicitly; preserve the caller's transaction instead.
                            statement = ""
                            for character in request["sql"]:
                                statement += character
                                if character == ";" and sqlite3.complete_statement(statement):
                                    db.execute(statement)
                                    statement = ""
                            if statement.strip():
                                db.execute(statement)
                        else:
                            cursor = db.execute(request["sql"], request["args"])
                            if operation == "run":
                                result = {"changes": db.execute("SELECT changes()").fetchone()[0], "lastInsertRowid": cursor.lastrowid or 0}
                            elif operation == "get":
                                row = cursor.fetchone()
                                result = dict(row) if row is not None else None
                            elif operation == "all":
                                result = [dict(row) for row in cursor.fetchall()]
                            else:
                                raise ValueError("Unsupported database operation")
                        response = {"result": encode(result)}
                    except Exception as error:
                        response = {"error": str(error)}
                    client.sendall(json.dumps(response).encode() + b"\n")
        if running:
            db.close()
    except Exception as error:
        pathlib.Path(directory, "error").write_text(str(error))
