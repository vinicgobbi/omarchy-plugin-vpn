// Runs the real VpnService in an offscreen Quickshell with a fake nmcli;
// skipped where there is no Quickshell (CI).
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawn, spawnSync } = require("node:child_process")
const { setTimeout: sleep } = require("node:timers/promises")

const UUID = "11111111-2222-3333-4444-555555555555"
const since = Math.floor(Date.now() / 1000) - 20
// A tunnel nothing goes through: every answer is the same each time.
const NMCLI = `#!/bin/bash
case "$*" in
  *"UUID,NAME,TYPE,DEVICE,STATE connection show") echo "${UUID}:Example VPN:vpn:eth0:activated" ;;
  *"connection show uuid "*) printf 'connection.timestamp:${since}\\nIP4.ADDRESS[1]:10.8.0.2/24\\n' ;;
esac
`

test("the uptime advances while nothing else changes", { skip: spawnSync("qs", ["--version"]).error ? "needs Quickshell" : false }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vpn-uptime-test-"))
  fs.copyFileSync(path.join(__dirname, "uptime.qml"), path.join(dir, "shell.qml"))
  // The service with whatever folders it imports.
  const service = fs.readFileSync(path.join(__dirname, "../VpnService.qml"), "utf8")
  const folders = [...service.matchAll(/^import "([^"/]+)/gm)].map((m) => m[1])
  for (const name of new Set(["VpnService.qml", ...folders])) fs.cpSync(path.join(__dirname, "..", name), path.join(dir, name), { recursive: true })
  fs.mkdirSync(path.join(dir, "bin"))
  fs.writeFileSync(path.join(dir, "bin/nmcli"), NMCLI, { mode: 0o755 })
  fs.writeFileSync(path.join(dir, "bin/tailscale"), "#!/bin/bash\nexit 1\n", { mode: 0o755 })
  const qs = spawn("qs", ["-p", dir, "--no-color"], {
    env: { ...process.env, PATH: path.join(dir, "bin") + ":" + process.env.PATH, QT_QPA_PLATFORM: "offscreen", QT_QUICK_BACKEND: "software", QT_QPA_PLATFORMTHEME: "" }
  })
  t.after(() => { qs.kill("SIGKILL"); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10 }) })
  let log = ""
  for (const out of [qs.stdout, qs.stderr]) out.on("data", (chunk) => { log += chunk })
  const shown = () => [...log.matchAll(/UPTIME (\d+)s/g)].map((m) => Number(m[1]))

  for (let i = 0; i < 100 && shown().length < 3; i++) await sleep(100)
  const seconds = shown()
  assert.ok(seconds.length >= 3, "it stopped at " + seconds + "\n" + log)
  assert.ok(seconds[0] >= 20 && seconds[2] > seconds[0], "it counts from the connect time: " + seconds)
  assert.ok(seconds[2] <= Date.now() / 1000 - since, "it is not ahead of the clock: " + seconds)
})
