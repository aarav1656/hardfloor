"""First paint with the Stellar RPC host blocked: recorded figures and the failure note must be there.

Run with browser-harness. E2E_URL picks the site.
"""
import base64
import os
import time

URL = os.environ.get("E2E_URL", "http://localhost:4178/")
SHOTS = os.environ.get("E2E_SHOTS", "/tmp")
exec(open(os.path.join(os.environ.get("E2E_WEB", os.getcwd()), "e2e", "console.py")).read())

PAGES = {
    "/": ["40,689 sats", "18.31005 USDC"],
    "/proof": ["45,000 USD", "40,689 sats", "0.68 USDC", "18.31005 USDC"],
    "/try": ["Run the whole put"],
    "/puts": ["Floor 45,000 USD per BTC", "40,000 sats"],
    "/puts/headers": ["Block the contract holds"],
    "/writers": ["1,952 bytes, sha256", "USDC in the account", "44,000 USD"],
}

new_tab("about:blank")
for domain in ("Runtime", "Log", "Page", "Network"):
    cdp(domain + ".enable")
failed = 0
for blocked in (True, False):
    cdp("Network.setBlockedURLs", urls=["*soroban-testnet.stellar.org*"] if blocked else [])
    for width, height in ((1440, 900), (390, 844)):
        cdp("Emulation.setDeviceMetricsOverride", width=width, height=height, deviceScaleFactor=1, mobile=width < 500)
        for page, figures in PAGES.items():
            cdp("Page.navigate", url="%s%s?b=%d&w=%d&t=%d" % (URL.rstrip("/"), page, blocked, width, time.time()))
            wait("!!document.querySelector('main h1')", 30)
            time.sleep(6)
            text = js("document.querySelector('main').innerText")
            missing = [f for f in figures if f not in text]
            blank = "\u00b7\u00b7\u00b7" in text
            note = js("[...document.querySelectorAll('main .failure')].map(e => e.textContent).find(t => t.startsWith('Live read failed')) || null")
            seen = js("(() => { const e = [...document.querySelectorAll('main .failure')].find(e => e.textContent.startsWith('Live read failed')); return !!e && e.getBoundingClientRect().height > 0 })()")
            differs = "differs from the record" in text
            want_note = blocked and page not in ("/", "/try")
            ok = not missing and not blank and not differs and seen == want_note
            failed += not ok
            print("blocked" if blocked else "open   ", width, page or "#/", "PASS" if ok else "FAIL", {"missing": missing, "blank": blank, "note": bool(note), "differs": differs})
            if blocked:
                shot = cdp("Page.captureScreenshot")["data"]
                with open("%s/hf-blocked-%s-%d.png" % (SHOTS, page[1:].replace("/", "-") or "home", width), "wb") as f:
                    f.write(base64.b64decode(shot))
cdp("Network.setBlockedURLs", urls=[])
print("failures:", failed)
if failed:
    raise SystemExit(1)
