#!/usr/bin/env python3
"""Reads Bitcoin mainnet headers for the audit from a public Electrum server.

The data proves itself: every header must link to the one before it and meet
the target it states. Writes fixtures/. Python 3 standard library only.
"""
import hashlib, json, os, socket, ssl, sys

HOSTS = [("electrum.blockstream.info", 50002), ("electrum.emzy.de", 50002), ("fortress.qtornado.com", 443)]
RUN = 8700  # more than the 8208 headers the contract keeps


def dsha(b):
    return hashlib.sha256(hashlib.sha256(b).digest()).digest()


class Client:
    def __init__(self, host, port):
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE  # self-signed servers; the proof of work is the check
        self.sock = ctx.wrap_socket(socket.create_connection((host, port), timeout=30), server_hostname=host)
        self.file = self.sock.makefile("rb")
        self.id = 0
        self.call("server.version", ["audit", "1.4"])

    def call(self, method, params):
        self.id += 1
        self.sock.sendall(json.dumps({"id": self.id, "method": method, "params": params}).encode() + b"\n")
        while True:
            r = json.loads(self.file.readline())
            if r.get("id") == self.id:
                if r.get("error"):
                    raise RuntimeError(r["error"])
                return r["result"]


def connect():
    for host, port in HOSTS:
        try:
            return Client(host, port)
        except Exception as e:
            print(host, e, file=sys.stderr)
    sys.exit("no server answered")


def fields(h):
    return h[4:36], int.from_bytes(h[68:72], "little"), int.from_bytes(h[72:76], "little")


def check(h, prev=None):
    bits = fields(h)[2]
    target = (bits & 0x7FFFFF) * (1 << (8 * ((bits >> 24) - 3)))
    assert int.from_bytes(dsha(h), "little") <= target, "proof of work"
    assert prev is None or h[4:36] == dsha(prev), "link"


def work(h):
    bits = fields(h)[2]
    return 2**256 // ((bits & 0x7FFFFF) * (1 << (8 * ((bits >> 24) - 3))) + 1)


def strip(raw):
    """Non-witness serialization of a segwit transaction."""
    if raw[4] != 0:
        return raw
    pos = 6

    def varint():
        nonlocal pos
        n = raw[pos]
        pos += 1
        if n < 0xFD:
            return n
        size = {0xFD: 2, 0xFE: 4, 0xFF: 8}[n]
        v = int.from_bytes(raw[pos:pos + size], "little")
        pos += size
        return v

    for _ in range(varint()):
        pos += 36
        n = varint()
        pos += n + 4
    for _ in range(varint()):
        pos += 8
        n = varint()
        pos += n
    return raw[:4] + raw[6:pos] + raw[-4:]


def main():
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    os.makedirs("fixtures", exist_ok=True)
    c = connect()
    tip = c.call("blockchain.headers.subscribe", [])["height"]

    rows = []
    start = bytes.fromhex(c.call("blockchain.block.header", [0]))
    for height in range(2016, tip + 1, 2016):
        two = bytes.fromhex(c.call("blockchain.block.headers", [height - 1, 2])["hex"])
        last, first = two[:80], two[80:]
        check(last)
        check(first, last)
        rows.append([height, fields(last)[2], fields(start)[1], fields(last)[1], fields(first)[2]])
        start = first
    json.dump(rows, open("fixtures/retargets.json", "w"))

    base = tip - 6 - RUN
    raw = b""
    first = base - 10
    while len(raw) < 80 * (RUN + 11):
        got = c.call("blockchain.block.headers", [first + len(raw) // 80, min(2016, RUN + 11 - len(raw) // 80)])
        raw += bytes.fromhex(got["hex"])
    heads = [raw[i:i + 80] for i in range(0, len(raw), 80)]
    for i, h in enumerate(heads):
        check(h, heads[i - 1] if i else None)
    open("fixtures/headers.bin", "wb").write(raw)

    # the coinbase of an early block, used as a real payment
    height = base + 2
    got = c.call("blockchain.transaction.id_from_pos", [height, 0, True])
    tx = strip(bytes.fromhex(c.call("blockchain.transaction.get", [got["tx_hash"]])))
    assert dsha(tx)[::-1].hex() == got["tx_hash"]
    branch = [bytes.fromhex(m)[::-1].hex() for m in got["merkle"]]
    epoch = bytes.fromhex(c.call("blockchain.block.header", [base - base % 2016]))
    json.dump({"base": base, "epoch_start": fields(epoch)[1], "coinbase_height": height,
               "coinbase": tx.hex(), "branch": branch,
               "work": str(sum(work(h) for h in heads[11:]))}, open("fixtures/meta.json", "w"))
    print("tip", tip, "retargets", len(rows), "headers from", first, "to", base + RUN)


main()
