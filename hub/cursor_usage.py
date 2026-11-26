"""Read the authenticated Cursor CLI usage screen on the account's computer."""
import fcntl
import json
import os
import pty
import re
import select
import signal
import struct
import sys
import termios
import time

ANSI = re.compile(r"\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]")
MONEY = r"\$[\d,]+(?:\.\d{2})?"


def report(text):
    if "Not logged in. Run /login first." in text:
        return {"status": "sign-in", "limits": []}
    if "not available for this plan in the CLI" in text or "not available for this account in the CLI" in text:
        return {"status": "not-reported", "limits": []}
    if "Failed to load usage data" in text:
        raise ValueError("Cursor could not load usage")

    headings = ("Monthly plan and on-demand usage", "Personal spend for the current billing period")
    start = max(text.rfind(heading) for heading in headings)
    if start < 0 or "View in dashboard" not in text[start:]:
        return None
    body = text[start:].split("View in dashboard", 1)[0]
    header = text[:start].rsplit("Usage", 1)[-1]
    reset = re.search(r"Resets ([A-Za-z]{3} \d{1,2})\b", header)
    plan = re.split(r"Resets |Current period", header)[0].strip(" ·•|─│-")
    details = [{"label": "Plan", "value": plan}] if plan and len(plan) <= 80 else []
    limits = []
    if body.startswith(headings[0]):
        for label in ("Included", "Auto", "API"):
            used = re.search(rf"\b{label}\s*:?\s*(\d{{1,3}})% used\b", body)
            if not used or int(used[1]) > 100:
                raise ValueError("Unrecognized usage meter")
            limits.append({"id": label.lower(), "label": label, "group": "Monthly CLI report", "remaining": 100 - int(used[1])})
        spend = re.search(rf"On-Demand\s*:?\s*({MONEY}(?:\s*/\s*{MONEY})?|Disabled|Unavailable)(?![\d,.…])", body)
        if not spend:
            raise ValueError("Unrecognized on-demand usage")
        detail = re.search(r"No personal limit|No monthly limit|On-demand usage is off|On-demand limit unavailable", body)
        value = spend[1] + (" · " + detail[0] if detail else "")
        details.append({"label": "On-demand spend", "value": value})
    else:
        for label, pattern in (("Personal spend · current cycle", r"Current(?: cycle)?"),
                               ("Personal spend · previous period", r"Previous(?: period)?")):
            amount = re.search(rf"\b{pattern}\s*:?\s*({MONEY})", body)
            if not amount:
                raise ValueError("Unrecognized pooled-plan spend")
            details.append({"label": label, "value": amount[1]})
    result = {"status": "ready", "limits": limits, "details": details}
    if reset:
        result["resetDate"] = reset[1]
    return result


def read_usage(binary):
    pid, fd = pty.fork()
    if pid == 0:
        fcntl.ioctl(0, termios.TIOCSWINSZ, struct.pack("HHHH", 48, 150, 0, 0))
        os.environ.update(TERM="xterm-256color", INK_SCREEN_READER="true", LANG="en_US.UTF-8",
                          LC_ALL="en_US.UTF-8", NO_OPEN_BROWSER="1")
        os.environ.pop("CI", None)
        os.execvp(binary, [binary, "--mode", "ask", "--trust", "--disable-auto-update", "--disable-indexing"])
    try:
        deadline = time.monotonic() + 16
        screen = bytearray()
        typed = submitted = False
        while time.monotonic() < deadline and len(screen) < 512_000:
            if not select.select([fd], [], [], 0.2)[0]:
                continue
            chunk = os.read(fd, 65536)
            if not chunk:
                break
            screen.extend(chunk)
            # Ink's screen-reader mode emits complete frames without graphical bars.
            text = " ".join(ANSI.sub("", screen.decode(errors="replace")).split())
            if not typed:
                if any(hint in text for hint in ("Plan, search, build anything", "Add a follow-up", "for commands")):
                    os.write(fd, b"/usage")
                    typed = True
                    screen.clear()
            elif not submitted:
                if "/usage" in text and "Show plan and on-demand usage" in text:
                    # Accept only the advertised slash command, never submit a model prompt.
                    os.write(fd, b"\r")
                    submitted = True
                    screen.clear()
            else:
                result = report(text)
                if result is not None:
                    return result
        raise ValueError("Usage screen unavailable")
    finally:
        os.close(fd)
        try:
            os.killpg(pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        os.waitpid(pid, 0)


if __name__ == "__main__":
    try:
        print(json.dumps(read_usage(sys.argv[1])))
    except (OSError, ValueError):
        sys.exit(1)
