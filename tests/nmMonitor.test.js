const test = require("node:test")
const assert = require("node:assert")
const { isRelevant } = require("../lib/nmMonitor.js")

// Line shapes from nmcli 1.58's message table; names invented.
const relevant = [
  "NetworkManager is running",
  "NetworkManager is stopped",
  "'Office Wifi' is now the primary connection",
  "There's no primary connection",
  "tun0: device created",
  "tun0: device removed",
  "tun0: connecting (getting IP configuration)",
  "tun0: connected (externally)",
  "tun0: disconnected",
  "wlan0: using connection 'Office Wifi'",
  "Example VPN: connection profile created",
  "Example VPN: connection profile changed",
  "Example VPN: connection profile removed",
  // A profile may be named like a noise line.
  "Hostname set to: connection profile changed",
  // Unknown and translated lines must not be mistaken for noise.
  "Something nmcli learns to say later",
  "Conectividade agora é 'completa'"
]

const noise = [
  "Connectivity is now 'full'",
  "Connectivity is now 'limited'  ",
  "Hostname set to 'example-host'",
  "Networkmanager is now in the 'connected' state",
  "Networkmanager is now in the 'connecting' state\r",
  "",
  "   "
]

for (const line of relevant) test("relevant: " + JSON.stringify(line), () => assert.strictEqual(isRelevant(line), true))
for (const line of noise) test("noise: " + JSON.stringify(line), () => assert.strictEqual(isRelevant(line), false))
