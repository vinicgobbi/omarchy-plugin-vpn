// Runs the real component in an offscreen Quickshell; skipped where there is
// none (CI).
const test = require("node:test")
const assert = require("node:assert")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawn, spawnSync } = require("node:child_process")
const { setTimeout: sleep } = require("node:timers/promises")

const missing = spawnSync("qs", ["--version"]).error ? "needs Quickshell" : false

test("CommandWatcher", { skip: missing }, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "command-watcher-"))
  // Quickshell imports nothing from outside its config folder.
  fs.copyFileSync(path.join(__dirname, "commandWatcher.qml"), path.join(tmp, "shell.qml"))
  fs.copyFileSync(path.join(__dirname, "../watch/CommandWatcher.qml"), path.join(tmp, "CommandWatcher.qml"))
  const mark = "cw-test-" + process.pid + "-"
  const events = []
  let log = ""
  const qs = spawn("qs", ["-p", tmp, "--no-color"], {
    env: { ...process.env, MARK: mark, TMP_DIR: tmp, QT_QPA_PLATFORM: "offscreen", QT_QUICK_BACKEND: "software", QT_QPA_PLATFORMTHEME: "" }
  })
  t.after(() => { qs.kill("SIGKILL"); fs.rmSync(tmp, { recursive: true }) })
  let rest = ""
  const read = (chunk) => {
    log += chunk
    const lines = (rest + chunk).split("\n")
    rest = lines.pop()
    for (const line of lines) {
      const m = /EVENT (\S+) (\S+)/.exec(line)
      if (m) events.push({ name: m[1], what: m[2], at: Date.now() })
    }
  }
  qs.stdout.on("data", read)
  qs.stderr.on("data", read)

  const count = (name, what) => events.filter((e) => e.name === name && e.what === what).length
  const last = (name) => events.filter((e) => e.name === name && /healthy/.test(e.what)).at(-1)?.what
  const alive = (name) => spawnSync("pgrep", ["-fc", "^" + mark + name]).stdout.toString().trim()

  for (let i = 0; i < 100 && !count("test", "acted"); i++) await sleep(100)
  assert.ok(count("test", "acted"), "the shell did not start:\n" + log)
  await sleep(2500)

  await t.test("a burst is one refresh, noise none, plus one at start", () => assert.strictEqual(count("burst", "changed"), 2))
  await t.test("a command that ends is started again", () => {
    assert.ok(count("dies", "started") >= 3)
    assert.ok(count("dies", "unhealthy") >= 2)
  })
  for (const name of ["fails", "missing"]) {
    await t.test(name + ": retried ever less often, up to the cap", () => {
      const at = events.filter((e) => e.name === name && e.what === "started").map((e) => e.at)
      const gaps = at.slice(1).map((v, i) => v - at[i])
      assert.ok(gaps.length >= 4, "gaps " + gaps)
      assert.ok(gaps[0] >= 190 && gaps[0] < 390, "gaps " + gaps)
      assert.ok(gaps.slice(1).every((g) => g >= 390), "gaps " + gaps)
      assert.strictEqual(last(name), "unhealthy")
      assert.ok(count(name, "changed") <= 1)
    })
  }
  await t.test("healthy again, with a refresh, once a retry stays up", () => {
    assert.strictEqual(count("recovers", "started"), 2)
    assert.strictEqual(last("recovers"), "healthy")
    assert.strictEqual(events.filter((e) => e.name === "recovers").at(-1).what, "changed")
  })
  await t.test("inactive or destroyed leaves no process", () => {
    assert.strictEqual(alive("stopped"), "0")
    assert.strictEqual(alive("destroyed"), "0")
  })
  await t.test("off and on again runs exactly one", () => assert.strictEqual(alive("toggled"), "1"))
  await t.test("a killed shell leaves no process", async () => {
    qs.kill("SIGKILL")
    await sleep(500)
    assert.strictEqual(alive(""), "0")
  })
})
