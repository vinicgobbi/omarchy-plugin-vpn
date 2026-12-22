// Runs the real VpnService in an offscreen Quickshell with a fake nmcli;
// skipped where there is no Quickshell (CI).
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const { missing, start, sleep } = require("./quickshell.js")

const UUID = "11111111-2222-3333-4444-555555555555"
const since = Math.floor(Date.now() / 1000) - 20
// A tunnel nothing goes through: every answer is the same each time.
const NMCLI = `#!/bin/bash
case "$*" in
  *"UUID,NAME,TYPE,DEVICE,STATE connection show") echo "${UUID}:Example VPN:vpn:eth0:activated" ;;
  *"connection show uuid "*) printf 'connection.timestamp:${since}\\nIP4.ADDRESS[1]:10.8.0.2/24\\n' ;;
esac
`

test("the uptime advances while nothing else changes", { skip: missing }, async (t) => {
  // The service with whatever folders it imports.
  const service = fs.readFileSync(path.join(__dirname, "../VpnService.qml"), "utf8")
  const folders = [...service.matchAll(/^import "([^"/]+)/gm)].map((m) => m[1])
  const run = start(t, "uptime.qml", [...new Set(["VpnService.qml", ...folders])], {}, (tmp) => {
    fs.mkdirSync(path.join(tmp, "bin"))
    fs.writeFileSync(path.join(tmp, "bin/nmcli"), NMCLI, { mode: 0o755 })
    fs.writeFileSync(path.join(tmp, "bin/tailscale"), "#!/bin/bash\nexit 1\n", { mode: 0o755 })
  })
  const shown = () => [...run.log.matchAll(/UPTIME (\d+)s/g)].map((m) => Number(m[1]))

  for (let i = 0; i < 100 && shown().length < 3; i++) await sleep(100)
  const seconds = shown()
  assert.ok(seconds.length >= 3, "it stopped at " + seconds + "\n" + run.log)
  assert.ok(seconds[0] >= 20 && seconds[2] > seconds[0], "it counts from the connect time: " + seconds)
  assert.ok(seconds[2] <= Date.now() / 1000 - since, "it is not ahead of the clock: " + seconds)
})
