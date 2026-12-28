"""Drives the Puts page: E2E_STEPS is a JSON list of [action, args...]. Run like drive.py, through BU_NAME.

open URL | click PUT_ID_OR_"" BUTTON_PREFIX | fill INPUT_ID VALUE | submit INPUT_ID | wait JS | text SELECTOR | shot NAME
"""
import base64
import json
import os
import time

exec(open(os.path.join(os.getcwd(), "e2e", "console.py")).read())
WIDTH = int(os.environ.get("E2E_WIDTH", "1200"))


def scope(put):
    if not put:
        return "document.querySelector('main')"
    return "document.querySelector('[data-put-ticket=\"%s\"]')" % put


def select(put):
    """A put's actions live in its ticket: pick the row first."""
    js("(() => { if (!document.querySelector('[data-put-ticket=\"%s\"]')) document.querySelector('[data-select=\"%s\"]').click(); })()" % (put, put))
    wait("!!document.querySelector('[data-put-ticket=\"%s\"]')" % put, 60)


def done():
    wait("!document.querySelector('[data-tone=busy]') && !!document.querySelector('[aria-live] [data-tone=good], [aria-live] [data-tone=bad]')", 300)
    print("  ->", js("document.querySelector('[aria-live] [data-tone=good], [aria-live] [data-tone=bad]').textContent"))


new_tab("about:blank")
for domain in ("Runtime", "Log", "Page"):
    cdp(domain + ".enable")
drain_events()
cdp("Emulation.setDeviceMetricsOverride", width=WIDTH, height=900, deviceScaleFactor=1, mobile=WIDTH < 500)
for step in json.loads(os.environ["E2E_STEPS"]):
    action, args = step[0], step[1:]
    print(action, *args)
    if action == "open":
        cdp("Page.navigate", url=args[0])
        wait("document.querySelectorAll('[data-put]').length > 0")
    elif action == "click":
        if args[0]:
            select(args[0])
        find = "[...%s.querySelectorAll('button')].find(b => !b.disabled && b.textContent.startsWith(%s))" % (scope(args[0]), json.dumps(args[1]))
        wait("!!(%s)" % find, 120)
        js("document.querySelectorAll('[aria-live] [data-tone=good], [aria-live] [data-tone=bad]').forEach(e => e.setAttribute('data-tone', 'stale'))")
        js(find + ".click()")
        time.sleep(1)
    elif action == "done":
        done()
    elif action == "fill":
        js(
            "(() => { const i = document.getElementById(%s);"
            " Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, %s);"
            " i.dispatchEvent(new Event('input', { bubbles: true })); })()" % (json.dumps(args[0]), json.dumps(args[1]))
        )
    elif action == "submit":
        js("document.getElementById(%s).form.requestSubmit()" % json.dumps(args[0]))
        time.sleep(1)
    elif action == "wait":
        wait(args[0], 300)
    elif action == "text":
        print("  ->", js("document.querySelector(%s)?.innerText" % json.dumps(args[0])))
    elif action == "card":
        if args[0]:
            select(args[0])
        print("  ->", js(scope(args[0]) + ".innerText"))
    elif action == "shot":
        size = cdp("Page.getLayoutMetrics")["cssContentSize"]
        data = cdp("Page.captureScreenshot", captureBeyondViewport=True, clip={"x": 0, "y": 0, "width": WIDTH, "height": size["height"], "scale": 1})["data"]
        with open("%s/%s-%d.png" % (os.environ.get("E2E_SHOTS", "evidence"), args[0], WIDTH), "wb") as f:
            f.write(base64.b64decode(data))
        over = js("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        if over > 0:
            errors.append("layout: sideways scroll %spx" % over)
drain()
for e in errors:
    print("FAIL", e)
print("errors:", len(errors))
