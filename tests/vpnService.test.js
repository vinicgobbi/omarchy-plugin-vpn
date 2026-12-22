// Drives the real VpnService in an offscreen Quickshell with a fake nmcli and
// tailscale; skipped where there is no Quickshell (CI).
const test = require("node:test")
const assert = require("node:assert")
const fs = require("node:fs")
const path = require("node:path")
const { spawnSync } = require("node:child_process")
const { missing, start, sleep } = require("./quickshell.js")

const UUID = "11111111-2222-3333-4444-555555555555"
// "connection show" answers with the list as it was when asked.
const NMCLI = `#!/bin/bash
cd "$TMP_DIR"
echo "$*" >> calls
case "$*" in
  monitor) echo "monitor LC_ALL=$LC_ALL" >> calls; [[ -e broken ]] && exit 1; exec -a "$MARK"monitor tail -n 0 -f events ;;
  *"connection show") list=$(<list); [[ -e slow ]] && sleep 1; echo "$list" ;;
  *"show uuid "*) [[ -e slowDetails ]] && sleep 1; printf 'connection.timestamp:1700000500\\nIP4.ADDRESS[1]:10.8.0.2/24\\n' ;;
  *"device show") printf 'GENERAL.DEVICE:tun0\\nIP4.ADDRESS[1]:10.8.0.2/24\\n' ;;
esac
`
const TAILSCALE = `#!/bin/bash
echo "tailscale $*" >> "$TMP_DIR/calls"
exit 1
`

function service(t, interval, { broken, opened = "", slowPoll } = {}) {
  const run = start(t, "vpnService.qml", ["VpnService.qml", "lib", "watch"], { INTERVAL: String(interval), OPENED: opened, LC_ALL: "" }, (tmp) => {
    fs.mkdirSync(path.join(tmp, "bin"))
    fs.writeFileSync(path.join(tmp, "bin/nmcli"), NMCLI, { mode: 0o755 })
    fs.writeFileSync(path.join(tmp, "bin/tailscale"), TAILSCALE, { mode: 0o755 })
    for (const name of ["events", "calls"]) fs.writeFileSync(path.join(tmp, name), "")
    if (broken) fs.writeFileSync(path.join(tmp, "broken"), "")
    set(tmp, "")
    if (slowPoll) {
      const file = path.join(tmp, "VpnService.qml"), code = fs.readFileSync(file, "utf8")
      assert.strictEqual(code.split("Math.max(60, ").length, 2)
      fs.writeFileSync(file, code.replace("Math.max(60, ", `Math.max(${slowPoll}, `))
    }
  })
  run.set = (state) => set(run.tmp, state)
  run.say = (line) => fs.appendFileSync(path.join(run.tmp, "events"), line + "\n")
  run.model = () => run.events.filter((e) => e.name === "model").at(-1)?.what
  run.calls = (end) => fs.readFileSync(path.join(run.tmp, "calls"), "utf8").split("\n").filter((l) => l.endsWith(end)).length
  run.settled = async () => {
    await run.until("the first list", () => run.model() === "down", 10000)
    await sleep(1000)
  }
  return run
}

function set(tmp, state) {
  fs.writeFileSync(path.join(tmp, "list"), `${UUID}:Example VPN:vpn:${state === "activated" ? "eth0" : ""}:${state}\n`)
}

const options = { skip: missing, concurrency: true }

test("VpnService", options, async (t) => {
  await Promise.all([
    t.test("a monitor line refreshes the model long before the poll", async (t) => {
      const run = service(t, 60)
      await run.settled()
      const before = run.calls("connection show")
      run.say("Connectivity is now 'limited'")
      await sleep(700)
      assert.strictEqual(run.calls("connection show"), before)
      run.set("activated")
      run.say("tun0: device created")
      const took = await run.until("the tunnel shows", () => run.model() === "up:tun0", 2000)
      t.diagnostic("refreshed after " + took + " ms, poll interval 60 s")
      assert.strictEqual(run.alive("monitor"), 1)
      assert.strictEqual(run.calls("monitor LC_ALL=C"), 1, "its lines are translated otherwise")
      run.kill()
      await run.until("no monitor is left", () => run.alive("monitor") === 0, 1000)
    }),
    t.test("a change during a running query is not lost", async (t) => {
      const run = service(t, 60)
      await run.settled()
      fs.writeFileSync(path.join(run.tmp, "slow"), "")
      const before = run.calls("connection show")
      run.say("tun0: device created")
      await run.until("the query runs", () => run.calls("connection show") > before, 2000)
      await sleep(200)
      run.set("activated")
      run.say("tun0: connected (externally)")
      await run.until("the tunnel shows", () => run.model() === "up:tun0", 5000)
    }),
    t.test("a change while the details are read is not lost", async (t) => {
      const run = service(t, 60)
      await run.settled()
      fs.writeFileSync(path.join(run.tmp, "slowDetails"), "")
      run.set("activated")
      run.say("tun0: device created")
      await run.until("the details are read", () => run.calls("show uuid " + UUID) === 1, 2000)
      run.set("")
      run.say("tun0: device removed")
      await sleep(500)
      assert.strictEqual(run.model(), "up", "still reading them")
      await run.until("the tunnel is gone", () => run.model() === "down", 3000)
    }),
    t.test("the details stay while they are read again", async (t) => {
      const run = service(t, 60)
      await run.settled()
      run.set("activated")
      run.say("tun0: device created")
      await run.until("the tunnel shows", () => run.model() === "up:tun0", 2000)
      const shown = run.events.length
      fs.writeFileSync(path.join(run.tmp, "slowDetails"), "")
      run.say("tun0: device changed")
      await run.until("they are read again", () => run.calls("show uuid " + UUID) === 2, 2000)
      await sleep(500)
      const since = run.events.slice(shown).filter((e) => e.name === "model").map((e) => e.what)
      assert.deepStrictEqual(since, ["up:tun0"], "the list was read, the details not yet")
    }),
    t.test("an open panel is kept up to date without a monitor line", async (t) => {
      const run = service(t, 1, { opened: "panel" })
      await run.settled()
      run.set("activated")
      await run.until("the tunnel shows", () => run.model() === "up:tun0", 2500)
      assert.strictEqual(run.alive("monitor"), 1)
    }),
    t.test("polling takes over when the monitor cannot run", async (t) => {
      const run = service(t, 1, { broken: true })
      await run.settled()
      run.set("activated")
      await run.until("the tunnel shows", () => run.model() === "up:tun0", 2000)
    }),
    t.test("polling takes over when the monitor dies, and stops when it is back", async (t) => {
      const run = service(t, 1)
      await run.settled()
      fs.writeFileSync(path.join(run.tmp, "broken"), "")
      spawnSync("pkill", ["-f", "^" + run.mark + "monitor"])
      run.set("activated")
      await run.until("the tunnel shows", () => run.model() === "up:tun0", 2500)
      fs.rmSync(path.join(run.tmp, "broken"))
      await run.until("the monitor is back", () => run.alive("monitor") === 1, 9000)
      await sleep(1700)
      const lists = run.calls("connection show"), polls = run.calls("status --json")
      await sleep(2500)
      assert.strictEqual(run.calls("connection show"), lists)
      assert.ok(run.calls("status --json") >= polls + 2, "Tailscale keeps polling")
    }),
    // A VPN without a device of its own, such as policy-based IPsec. The minute
    // that it may take is shortened to 2 s here.
    t.test("a change without a monitor line shows in the end", async (t) => {
      const run = service(t, 1, { slowPoll: 2 })
      await run.settled()
      const before = run.calls("connection show")
      run.set("activated")
      const took = await run.until("the tunnel shows", () => run.model() === "up:tun0", 4000)
      assert.ok(run.calls("connection show") <= before + 2, "slower than the 1 s interval, after " + took + " ms")
      assert.strictEqual(run.alive("monitor"), 1)
    }),
    t.test("an attempt that fails without a monitor line does not stay connecting", async (t) => {
      const run = service(t, 1)
      await run.settled()
      run.set("activating")
      run.say("wlan0: using connection 'Office Wifi'")
      await run.until("it is connecting", () => run.model() === "connecting", 2000)
      run.set("")
      await run.until("it is down", () => run.model() === "down", 2000)
    }),
    t.test("an open credentials dialog holds the list until it closes", async (t) => {
      const run = service(t, 1, { opened: "dialog" })
      await run.until("the dialog closes", () => run.events.some((e) => e.what === "closed"), 10000)
      const closed = run.events.findIndex((e) => e.what === "closed")
      assert.ok(!run.events.slice(0, closed).some((e) => e.what === "down"), "no list before it closes")
      await run.until("the list shows", () => run.model() === "down", 1000)
    }),
    // It has no row left to cancel it from, and would hold the list.
    t.test("a credentials dialog closes when its profile is gone", async (t) => {
      const run = service(t, 60, { opened: "gone" })
      await run.until("the list shows", () => run.model() === "down", 10000)
      await run.until("the dialog closes", () => run.events.some((e) => e.what === "closed"), 1000)
    })
  ])
})
