const test = require("node:test")
const assert = require("node:assert/strict")
const Nm = require("../lib/nm.js")

const UUID = "11111111-2222-3333-4444-555555555555"

// Shape of the details script's output for a split-tunnel OpenVPN profile
// whose parent device is the ethernet card (eth0) and whose tunnel is tun0.
const SPLIT = [
  "@conn " + UUID,
  "connection.timestamp:1700000500",
  "GENERAL.DEVICES:eth0",
  "GENERAL.DEFAULT:no",
  "IP4.ADDRESS[1]:10.8.0.2/24",
  "IP4.ADDRESS[2]:10.8.0.3/24",
  "IP4.GATEWAY:",
  "IP4.ROUTE[1]:dst = 10.8.0.0/24, nh = 0.0.0.0, mt = 50",
  "IP4.ROUTE[2]:dst = 192.0.2.0/24, nh = 10.8.0.1, mt = 50",
  "IP4.ROUTE[3]:dst = 192.0.2.0/24, nh = 10.8.0.1, mt = 50",
  "IP4.DNS[1]:10.8.0.1",
  "IP4.DNS[2]:192.0.2.53",
  "VPN.GATEWAY:198.51.100.7:1194",
  "VPN.BANNER:<b>hi</b>",
  "@devices",
  "GENERAL.DEVICE:eth0",
  "IP4.ADDRESS[1]:192.0.2.10/24",
  "",
  "GENERAL.DEVICE:tun0",
  "IP4.ADDRESS[1]:10.8.0.2/24",
  "",
  "GENERAL.DEVICE:docker0",
  "IP4.ADDRESS[1]:198.51.100.1/24",
  "@sysfs",
  "eth0:900:800",
  "tun0:1536:2048",
  ""
].join("\n")

test("splitTerse unescapes colons and backslashes", () => {
  assert.deepEqual(Nm.splitTerse("u1:work\\: lab:vpn:eth0:activated"), ["u1", "work: lab", "vpn", "eth0", "activated"])
  assert.deepEqual(Nm.splitTerse("u1:a\\\\b:vpn::"), ["u1", "a\\b", "vpn", "", ""])
})

test("active details: tunnel interface, server, routes, traffic, connect time", () => {
  const d = Nm.parseActiveDetails(SPLIT)[UUID]
  assert.equal(d.iface, "tun0") // not the parent eth0
  assert.equal(d.ip, "10.8.0.2/24")
  assert.equal(d.dns, "10.8.0.1,192.0.2.53")
  assert.equal(d.server, "198.51.100.7:1194")
  assert.equal(d.allTraffic, false)
  assert.deepEqual(d.routes, ["10.8.0.0/24", "192.0.2.0/24"]) // deduplicated
  assert.equal(d.rx, 1536)
  assert.equal(d.tx, 2048)
  assert.equal(d.hasStats, true)
  assert.equal(d.connectedSince, 1700000500)
  assert.ok(!JSON.stringify(d).includes("hi"), "the server's banner is left out")
})

test("a device keeps its own addresses, wherever it is listed", () => {
  assert.deepEqual(Nm.parseDeviceAddresses(SPLIT.split("@devices\n")[1].split("@sysfs")[0]),
    { eth0: ["192.0.2.10/24"], tun0: ["10.8.0.2/24"], docker0: ["198.51.100.1/24"] })
})

// Servers hand out the same private addresses.
test("two tunnels with one address: neither is taken for the other", () => {
  const other = "22222222-2222-3333-4444-555555555555"
  const both = SPLIT.replace("@devices", "@conn " + other + "\nIP4.ADDRESS[1]:10.8.0.2/24\n@devices")
    .replace("@sysfs", "\nGENERAL.DEVICE:tun1\nIP4.ADDRESS[1]:10.8.0.2/24\n@sysfs") + "tun1:5:6\n"
  const d = Nm.parseActiveDetails(both)
  for (const uuid of [UUID, other]) {
    assert.equal(d[uuid].ip, "10.8.0.2/24")
    assert.deepEqual([d[uuid].iface, d[uuid].hasStats, d[uuid].rx, d[uuid].tx], ["", false, 0, 0])
  }
})

// Link-local addresses and routes are no news, every tunnel has them.
const V6 = [
  "@conn " + UUID,
  "connection.timestamp:1700000500",
  "GENERAL.DEFAULT:no",
  "GENERAL.DEFAULT6:no",
  "IP6.ADDRESS[1]:fe80::aaaa/64",
  "IP6.ADDRESS[2]:2001:db8:1::2/64",
  "IP6.ROUTE[1]:dst = fe80::/64, nh = ::, mt = 256",
  "IP6.ROUTE[2]:dst = 2001:db8:1::/64, nh = ::, mt = 50",
  "IP6.ROUTE[3]:dst = 2001:db8:2::/48, nh = 2001:db8:1::1, mt = 50",
  "IP6.DNS[1]:2001:db8:1::53",
  "VPN.GATEWAY:[2001:db8:9::7]:1194",
  "@devices",
  "GENERAL.DEVICE:eth0",
  "IP6.ADDRESS[1]:2001:db8:9::10/64",
  "",
  "GENERAL.DEVICE:tun0",
  "IP6.ADDRESS[1]:2001:db8:1::2/64",
  "IP6.ADDRESS[2]:fe80::aaaa/64",
  "@sysfs",
  "eth0:9:8",
  "tun0:1536:2048"
].join("\n")

test("a VPN with IPv6 only", () => {
  assert.deepEqual(Nm.parseActiveDetails(V6)[UUID], {
    ip: "2001:db8:1::2/64", dns: "2001:db8:1::53", server: "[2001:db8:9::7]:1194", iface: "tun0",
    allTraffic: false, routes: ["2001:db8:1::/64", "2001:db8:2::/48"], hasStats: true, rx: 1536, tx: 2048,
    connectedSince: 1700000500
  })
  assert.equal(Nm.parseActiveDetails(V6.replace("DEFAULT6:no", "DEFAULT6:yes"))[UUID].allTraffic, true)
  assert.equal(Nm.parseActiveDetails(V6.replace("dst = 2001:db8:2::/48", "dst = ::/0"))[UUID].allTraffic, true)
})

test("a VPN with both: the IPv4 address shows, and IPv4 decides on all traffic", () => {
  const both = SPLIT.replace("IP4.GATEWAY:", "GENERAL.DEFAULT6:yes\nIP6.ADDRESS[1]:2001:db8:1::2/64\nIP6.DNS[1]:2001:db8:1::53\nIP6.ROUTE[1]:dst = ::/0, nh = ::, mt = 50")
  const d = Nm.parseActiveDetails(both)[UUID]
  assert.equal(d.ip, "10.8.0.2/24")
  assert.equal(d.dns, "2001:db8:1::53,10.8.0.1,192.0.2.53")
  assert.equal(d.allTraffic, false)
  assert.ok(d.routes.includes("::/0") && d.routes.includes("192.0.2.0/24"))
})

test("two tunnels with one IPv4 address are told apart by the link-local one", () => {
  const other = "22222222-2222-3333-4444-555555555555"
  const conn = (uuid, ll) => ["@conn " + uuid, "IP4.ADDRESS[1]:10.8.0.2/24", "IP6.ADDRESS[1]:" + ll]
  const device = (name, ll) => ["GENERAL.DEVICE:" + name, "IP4.ADDRESS[1]:10.8.0.2/24", "IP6.ADDRESS[1]:" + ll]
  const d = Nm.parseActiveDetails([...conn(UUID, "fe80::a/64"), ...conn(other, "fe80::b/64"),
    "@devices", ...device("tun0", "fe80::a/64"), ...device("tun1", "fe80::b/64"), "@sysfs", "tun0:1:2", "tun1:3:4"].join("\n"))
  assert.deepEqual([d[UUID].iface, d[UUID].rx, d[other].iface, d[other].rx], ["tun0", 1, "tun1", 3])
})

test("active details: missing pieces degrade instead of throwing", () => {
  const d = Nm.parseActiveDetails("@conn " + UUID + "\nconnection.timestamp:1700000500\n@devices\n@sysfs\n")[UUID]
  assert.equal(d.iface, "")
  assert.equal(d.hasStats, false)
  assert.equal(d.connectedSince, 1700000500)
  assert.deepEqual(Nm.parseActiveDetails(""), {})
})

test("all traffic: GENERAL.DEFAULT, a default route, or the def1 pair", () => {
  assert.equal(Nm.parseConnectionDetails("GENERAL.DEFAULT:yes").allTraffic, true)
  assert.equal(Nm.parseConnectionDetails("IP4.ROUTE[1]:dst = 0.0.0.0/0, nh = 10.8.0.1, mt = 50").allTraffic, true)
  assert.equal(Nm.parseConnectionDetails(
    "IP4.ROUTE[1]:dst = 0.0.0.0/1, nh = 10.8.0.1, mt = 50\nIP4.ROUTE[2]:dst = 128.0.0.0/1, nh = 10.8.0.1, mt = 50").allTraffic, true)
  assert.equal(Nm.parseConnectionDetails("GENERAL.DEFAULT:no\nIP4.ROUTE[1]:dst = 0.0.0.0/1, nh = 10.8.0.1, mt = 50").allTraffic, false)
})

test("formatRoutes caps the list", () => {
  assert.equal(Nm.formatRoutes([]), "")
  assert.equal(Nm.formatRoutes(["10.8.0.0/24", "192.0.2.0/24"]), "10.8.0.0/24, 192.0.2.0/24")
  assert.equal(Nm.formatRoutes(["a", "b", "c", "d", "e", "f"], 4), "a, b, c, d +2 more")
  assert.equal(Nm.formatRoutes(["a", "b", "c", "d"]), "a, b, c +1 more")
})

test("formatBytes", () => {
  assert.equal(Nm.formatBytes(0), "0 B")
  assert.equal(Nm.formatBytes(1023), "1023 B")
  assert.equal(Nm.formatBytes(1536), "1.5 KiB")
  assert.equal(Nm.formatBytes(50 * 1024 * 1024), "50 MiB")
  assert.equal(Nm.formatBytes(3 * 1024 * 1024 * 1024), "3.0 GiB")
  assert.equal(Nm.formatBytes(2 * Math.pow(1024, 4)), "2.0 TiB")
  assert.equal(Nm.formatBytes(5000 * Math.pow(1024, 4)), "5000 TiB") // no unit above
  assert.equal(Nm.formatBytes("junk"), "0 B")
})

test("formatDuration", () => {
  assert.equal(Nm.formatDuration(42), "42s")
  assert.equal(Nm.formatDuration(300), "5m")
  assert.equal(Nm.formatDuration(4320), "1h 12m")
  assert.equal(Nm.formatDuration(187200), "2d 4h")
  assert.equal(Nm.formatDuration(-5), "0s")
})
