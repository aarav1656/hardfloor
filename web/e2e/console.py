"""Console error capture and waiting, shared by drive.py and puts.py."""
errors = []


def drain():
    for e in drain_events():
        m, p = e.get("method"), e.get("params", {})
        if m == "Runtime.consoleAPICalled" and p.get("type") in ("error", "assert"):
            errors.append("console: " + " ".join(str(a.get("value", a.get("description"))) for a in p["args"]))
        elif m == "Runtime.exceptionThrown":
            d = p["exceptionDetails"]
            errors.append("exception: " + d.get("exception", {}).get("description", d.get("text", "")))
        elif m == "Log.entryAdded" and p["entry"]["level"] == "error":
            errors.append("log: " + p["entry"]["text"] + " " + p["entry"].get("url", ""))


def wait(expr, seconds=90):
    end = time.time() + seconds
    while time.time() < end:
        drain()
        if js(expr):
            return
        time.sleep(0.5)
    raise SystemExit("timed out waiting for: " + expr + "\n" + js("document.querySelector('main').innerText")[:1500])
