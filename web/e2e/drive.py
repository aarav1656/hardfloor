"""Loads the built app at one width over CDP and fails on console errors, sideways scroll or hidden sections.

Run through e2e/run.sh.
"""
import base64
import json
import os
import time

URL = os.environ.get("E2E_URL", "http://localhost:4178")
WIDTH = int(os.environ.get("E2E_WIDTH", "1200"))
SHOTS = os.environ.get("E2E_SHOTS", "evidence")
exec(open(os.path.join(os.getcwd(), "e2e", "console.py")).read())


def check(name):
    time.sleep(1)
    drain()
    over = js("document.documentElement.scrollWidth - document.documentElement.clientWidth")
    if over > 0:
        errors.append(f"layout: {name} scrolls sideways by {over}px at {WIDTH}")
    hidden = js(
        "[...document.querySelectorAll('main h1, main h2, main section, main figure, main li, main aside, main form')]"
        ".filter(e => !e.closest('[hidden]') && !e.closest('details:not([open])') && !e.matches('.sr-only') && (() => { const r = e.getBoundingClientRect(), s = getComputedStyle(e);"
        " return !r.width || !r.height || s.visibility === 'hidden' || s.opacity === '0'; })())"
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
wait("/18\\.31005 USDC/.test(document.querySelector('main')?.innerText)")
check("home")

for page, ready in (
    ("how-it-works", "!!document.querySelector('main ol')"),
    ("why", "!!document.querySelector('main blockquote')"),
    ("no-oracle", "document.querySelectorAll('main tbody tr').length > 0"),
    ("before-you-send", "!!document.querySelector('main dl')"),
    ("proof", "/USD/.test(document.querySelector('[data-floor]')?.textContent)"),
    ("puts/write", "!!document.querySelector('main form')"),
    ("try", "!!document.querySelector('[data-run] li')"),
    ("puts", "!!document.querySelector('main [data-put]')"),
    ("puts/headers", "/Blocks behind the public tip|deployments/.test(document.querySelector('main').innerText)"),
    ("writers", "/USDC in the account|deployment file|deployments/.test(document.querySelector('main').innerText)"),
):
    js(f"history.pushState(null, '', '/{page}'); dispatchEvent(new PopStateEvent('popstate'))")
    wait(ready)
    check(page.replace('/', '-'))
    if page == "try" and os.environ.get("E2E_RUN", "1") == "1":
        js("[...document.querySelectorAll('main button')].find(b => b.textContent === 'Run the whole put').click()")
        wait("!!document.querySelector('[data-tone=good], [data-tone=bad]')", 900)
        outcome = js("document.querySelector('[data-tone=good], [data-tone=bad]').textContent")
        print(outcome)
        if not js("!!document.querySelector('[data-tone=good]')"):
            errors.append("try: " + outcome)
        print(js("[...document.querySelectorAll('[data-run] p')].map(p => p.textContent).join('\\n')"))
        check("try-done")

for e in errors:
    print("FAIL", e)
print("errors:", len(errors))
if errors:
    raise SystemExit(1)
