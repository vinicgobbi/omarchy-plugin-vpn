// What the panel's NetworkManager actions do, against the real VpnService.
const test = require("node:test")
const assert = require("node:assert")
const { setTimeout: sleep } = require("node:timers/promises")
const { missing, open, list, NEEDS_SECRETS } = require("./flows.js")

test("NetworkManager flows", { skip: missing, concurrency: true }, async (t) => {
  await Promise.all([
    // The dialog holds the list, which would say "Connecting…" as long as it asks.
    t.test("the row is up to date when the dialog opens", async (t) => {
      const s = await open(t)
      s.hold()
      s.fail("up", NEEDS_SECRETS)
      s.put("list", list("activating"))
      await s.call("toggleOvProfile", s.state().ovProfiles[0])
      await s.refresh("it connects", (v) => v.ovProfiles[0].connecting)
      s.put("list", list(""))
      s.release()
      await s.wait("the dialog opens", (v) => v.credDialogOpen)
      await sleep(1000)
      assert.deepStrictEqual([s.state().credDialogOpen, s.state().ovProfiles[0].connecting], [true, false])
    })
  ])
})
