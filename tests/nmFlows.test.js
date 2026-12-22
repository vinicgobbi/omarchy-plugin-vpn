// What the panel's NetworkManager actions do, against the real VpnService.
const test = require("node:test")
const assert = require("node:assert")
const fs = require("node:fs")
const { setTimeout: sleep } = require("node:timers/promises")
const { missing, open, list, UUID, NEEDS_SECRETS } = require("./flows.js")

const OTHER = "22222222-2222-3333-4444-555555555555"
const both = (state, other) => list(state) + list(other).replace(UUID, OTHER)
const idle = (v) => v.ovBusyUuid === ""
const UP = ["nmcli", "connection", "up", "uuid", UUID]

// Lets a toggle fail for want of secrets and returns the state with the dialog.
async function openDialog(s, vpnData) {
  s.put("vpn.data", "vpn.data:" + vpnData + "\n")
  s.fail("up", NEEDS_SECRETS)
  await s.call("toggleOvProfile", s.state().ovProfiles[0])
  const state = await s.wait("the dialog opens", (v) => v.credDialogOpen)
  assert.strictEqual(state.credUuid, UUID)
  assert.deepStrictEqual(s.actions(), [UP])
  return state
}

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
    }),

    t.test("no credentials dialog for a profile deleted meanwhile", async (t) => {
      const s = await open(t)
      s.fail("up", NEEDS_SECRETS)
      s.put("hold-vpn.data", "")
      s.put("list", list("").replace(UUID, "22222222-2222-3333-4444-555555555555"))
      await s.call("toggleOvProfile", s.state().ovProfiles[0])
      await s.wait("the list goes on", (v) => v.ovProfiles[0].uuid !== UUID)
      fs.rmSync(s.file("hold-vpn.data"))
      await sleep(500)
      assert.strictEqual(s.state().credDialogOpen, false)
    }),

    t.test("details that hang do not hold the list", async (t) => {
      const s = await open(t, { list: list("activated") })
      const reads = () => s.read("calls").split("\x1fdevice\x1fshow\n").length
      const before = reads()
      s.put("hang", "nmcli * device show")
      await s.call("refresh")
      await s.run.until("they are read", () => reads() > before, 3000)
      s.put("list", list(""))
      await s.refresh("the list goes on", (v) => v.ovProfiles[0] && !v.ovProfiles[0].active)
    }),

    t.test("another profile's switch while credentials are being tried", async (t) => {
      const s = await open(t, { list: both("", "") })
      await openDialog(s, "connection-type = password, password-flags = 1")
      s.succeed("up")
      s.put("hold-up", "")
      await s.call("submitCredentials", "alice", "pw-secret", "", true)
      const v = await s.call("toggleOvProfile", s.state().ovProfiles[1])
      assert.deepStrictEqual([v.ovBusyUuid, v.credBusy, v.credUuid], ["", true, UUID])
      fs.rmSync(s.file("hold-up"))
      await s.wait("the attempt ends", (v) => !v.credBusy)
      assert.ok(!s.actions().some((a) => a.includes(OTHER)))
    }),

    t.test("another profile's switch closes the dialog", async (t) => {
      const s = await open(t, { list: both("", "") })
      await openDialog(s, "connection-type = password, password-flags = 1")
      s.succeed("up")
      s.put("list", both("", "activated"))
      let v = await s.call("toggleOvProfile", s.state().ovProfiles[1])
      assert.deepStrictEqual([v.credDialogOpen, v.ovBusyUuid], [false, OTHER])
      // The dialog held the list: the switch would have sent "up" again.
      v = await s.wait("it shows as up", (v) => v.ovProfiles[1].active && idle(v))
      await s.call("toggleOvProfile", v.ovProfiles[1])
      await s.wait("down ends", idle)
      assert.deepStrictEqual(s.actions(), [["nmcli", "connection", "up", "uuid", OTHER], ["nmcli", "connection", "down", "uuid", OTHER]])
    })
  ])
})
