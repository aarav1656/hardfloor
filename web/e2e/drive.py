"""Loads the built app at one width over CDP and fails on console errors, sideways scroll or hidden sections.

Run through e2e/run.sh.
"""
import base64
import json
import os
import time

URL = os.environ.get("E2E_URL", "http://localhost:4178")
WIDTH = int(os.environ.get("E2E_WIDTH", "1200"))
SHOTS = os.environ.get("E2E_SHOTS", "/tmp/hf-shots")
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


def check(name):
    time.sleep(1)
    drain()
    over = js("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    if over > 0:
        errors.append(f"layout: {name} scrolls sideways by {over}px at {WIDTH}")
    hidden = js(
        "[...document.querySelectorAll('main h1, main h2, main section, main figure, main li, main aside, main form')]"
        ".filter(e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e);"
        " return !r.width || !r.height || s.visibility === 'hidden' || s.opacity === '0'; })"
        ".map(e => e.tagName + ' ' + e.textContent.slice(0, 40))"
    )
    if hidden:
        errors.append(f"hidden on {name}: {hidden}")
    size = cdp("Page.getLayoutMetrics")["cssContentSize"]
    data = cdp(
        "Page.captureScreenshot",
        captureBeyondViewport=True,
        clip={"x": 0, "y": 0, "width": WIDTH, "height": size["height"], "scale": 1},
    )["data"]
    os.makedirs(SHOTS, exist_ok=True)
    with open(f"{SHOTS}/{name}-{WIDTH}.png", "wb") as f:
        f.write(base64.b64decode(data))
    print("checked", name, WIDTH)


new_tab("about:blank")
for domain in ("Runtime", "Log", "Page"):
    cdp(domain + ".enable")
drain_events()
cdp("Emulation.setDeviceMetricsOverride", width=WIDTH, height=900, deviceScaleFactor=1, mobile=WIDTH < 500)
cdp("Emulation.setEmulatedMedia", features=[{"name": "prefers-reduced-motion", "value": "reduce"}])
cdp("Page.navigate", url=URL + "/")
wait("/\\d{3},\\d{3}/.test(document.querySelector('.height')?.textContent ?? '')")
check("overview")

for page, ready in (("try", "!!document.querySelector('.run li')"), ("puts", "/All puts|deployments/.test(document.querySelector('main').innerText)")):
    js(f"location.hash = '#/{page}'")
    wait(ready)
    check(page)
    if page == "try" and os.environ.get("E2E_RUN", "1") == "1":
        js("[...document.querySelectorAll('main button')].find(b => b.textContent === 'Run the whole put').click()")
        wait("!!document.querySelector('.success, .failure')", 900)
        outcome = js("document.querySelector('.success, .failure').textContent")
        print(outcome)
        if not js("!!document.querySelector('.success')"):
            errors.append("try: " + outcome)
        print(js("[...document.querySelectorAll('.run p')].map(p => p.textContent).join('\\n')"))
        check("try-done")

for e in errors:
    print("FAIL", e)
print("errors:", len(errors))
if errors:
    raise SystemExit(1)
