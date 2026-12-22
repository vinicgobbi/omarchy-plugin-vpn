// Runs the real component in an offscreen Quickshell; skipped where there is
// none (CI).
const test = require("node:test")
const assert = require("node:assert")
const { missing, start, sleep } = require("./quickshell.js")

test("CommandWatcher", { skip: missing }, async (t) => {
  const run = start(t, "commandWatcher.qml", ["watch/CommandWatcher.qml"])
  const { events, alive } = run

  const count = (name, what) => events.filter((e) => e.name === name && e.what === what).length
  const last = (name) => events.filter((e) => e.name === name && /healthy/.test(e.what)).at(-1)?.what

  await run.until("the shell starts", () => count("test", "acted"), 10000)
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
      // Uncapped, the third would be 800.
      assert.ok(gaps.slice(1).every((g) => g >= 390 && g < 790), "gaps " + gaps)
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
    assert.strictEqual(alive("stopped"), 0)
    assert.strictEqual(alive("destroyed"), 0)
  })
  await t.test("off and on again runs exactly one", () => assert.strictEqual(alive("toggled"), 1))
  await t.test("a killed shell leaves no process", async () => {
    run.kill()
    await sleep(500)
    assert.strictEqual(alive(""), 0)
  })
})
