// Pure parsing and formatting for NetworkManager (nmcli) output. No QML or
// Quickshell types in here: functions take text and return plain objects, so
// the same file is imported by VpnService.qml and run by `node --test tests/`.

// Splits one line of multi-column `nmcli -t` output. nmcli backslash-escapes
// ":" and "\" inside a field, so a plain split(":") breaks names like "a:b".
function splitTerse(line) {
  var fields = [], cur = ""
  for (var i = 0; i < line.length; i++) {
    var c = line[i]
    if (c === "\\" && i + 1 < line.length) cur += line[++i]
    else if (c === ":") { fields.push(cur); cur = "" }
    else cur += c
  }
  fields.push(cur)
  return fields
}

// `nmcli -t connection show <uuid>` prints "KEY:value" lines whose value is
// NOT escaped (VPN.GATEWAY is "host:port"), so only the first ":" separates.
function parseConnectionDetails(text) {
  var d = { address: "", addresses: [], dns: [], server: "", allTraffic: false, routes: [], timestamp: 0 }
  var default6 = false
  String(text || "").split("\n").forEach(function(line) {
    var sep = line.indexOf(":")
    if (sep < 0) return
    var key = line.substring(0, sep).replace(/\[\d+\]$/, "")
    var value = line.substring(sep + 1).trim()
    if (value === "") return
    // nmcli lists IP4 before IP6, so an IPv4 address is the one to show.
    if (key === "IP4.ADDRESS" || key === "IP6.ADDRESS") {
      d.addresses.push(value)
      if (!d.address && !isLinkLocal(value)) d.address = value
    }
    else if (key === "IP4.DNS" || key === "IP6.DNS") d.dns.push(value)
    else if (key === "VPN.GATEWAY") d.server = value
    else if (key === "GENERAL.DEFAULT") d.allTraffic = d.allTraffic || value === "yes"
    else if (key === "GENERAL.DEFAULT6") default6 = value === "yes"
    // nm-settings(5) says NetworkManager refreshes this periodically, but it
    // is only written when the connection activates or deactivates (and when
    // NetworkManager exits), so on an active connection it is the connect time.
    else if (key === "connection.timestamp") d.timestamp = parseInt(value, 10) || 0
    else if (key === "IP4.ROUTE" || key === "IP6.ROUTE") {
      // "dst = 10.8.0.0/24, nh = 0.0.0.0, mt = 50"
      var m = /(?:^|,\s*)dst = ([0-9A-Fa-f:.]+\/\d+)/.exec(value)
      if (m && !isLinkLocal(m[1]) && d.routes.indexOf(m[1]) < 0) d.routes.push(m[1])
    }
  })
  // A default route, or OpenVPN's "redirect-gateway def1" pair of /1 routes,
  // sends everything through the tunnel whatever GENERAL.DEFAULT says.
  if (d.routes.indexOf("0.0.0.0/0") >= 0 ||
      (d.routes.indexOf("0.0.0.0/1") >= 0 && d.routes.indexOf("128.0.0.0/1") >= 0)) d.allTraffic = true
  // IPv6 only counts as all traffic when there is no IPv4 left outside it.
  if (d.address.indexOf(":") >= 0 && (default6 || d.routes.indexOf("::/0") >= 0)) d.allTraffic = true
  return d
}

function isLinkLocal(address) { return /^fe[89ab]/i.test(address) }

// `nmcli -t -f GENERAL.DEVICE,IP4.ADDRESS,IP6.ADDRESS device show` -> { device: [address/prefix, ...] }
function parseDeviceAddresses(text) {
  var devices = {}, current = ""
  String(text || "").split("\n").forEach(function(line) {
    var sep = line.indexOf(":")
    if (sep < 0) return
    var key = line.substring(0, sep), value = line.substring(sep + 1).trim()
    if (key === "GENERAL.DEVICE") { current = value; devices[current] = [] }
    else if (/^IP[46]\.ADDRESS\[\d+\]$/.test(key) && current) devices[current].push(value)
  })
  return devices
}

// A VPN's active connection reports its parent device (the ethernet or wifi
// card) in GENERAL.DEVICES. The tunnel is the device that carries the
// connection's own addresses. Servers can hand out the same private address, so
// the next one, usually the link-local, narrows it down; "" when none does.
function findInterface(deviceAddresses, addresses) {
  var names = []
  addresses.forEach(function(address) {
    var having = Object.keys(deviceAddresses).filter(function(name) { return deviceAddresses[name].indexOf(address) >= 0 })
    if (names.length === 0) names = having
    else if (names.length > 1) names = names.filter(function(name) { return having.indexOf(name) >= 0 })
  })
  return names.length === 1 ? names[0] : ""
}

// Lines of "iface:rx_bytes:tx_bytes" read from /sys/class/net.
function parseInterfaceStats(text) {
  var stats = {}
  String(text || "").split("\n").forEach(function(line) {
    var p = line.split(":")
    if (p.length !== 3 || p[0] === "") return
    stats[p[0]] = { rx: parseInt(p[1], 10) || 0, tx: parseInt(p[2], 10) || 0 }
  })
  return stats
}

// Parses the whole output of VpnService's details script: "@conn <uuid>"
// blocks, then "@devices", then "@sysfs". Returns { uuid: details }.
function parseActiveDetails(text) {
  var conns = {}, devicesText = "", sysfsText = "", section = "", uuid = ""
  String(text || "").split("\n").forEach(function(line) {
    if (line.indexOf("@conn ") === 0) { section = "conn"; uuid = line.substring(6).trim(); conns[uuid] = ""; return }
    if (line === "@devices") { section = "devices"; return }
    if (line === "@sysfs") { section = "sysfs"; return }
    if (section === "conn") conns[uuid] += line + "\n"
    else if (section === "devices") devicesText += line + "\n"
    else if (section === "sysfs") sysfsText += line + "\n"
  })
  var devices = parseDeviceAddresses(devicesText), stats = parseInterfaceStats(sysfsText), result = {}
  for (var u in conns) {
    var d = parseConnectionDetails(conns[u])
    var iface = findInterface(devices, d.addresses)
    var s = stats[iface] || { rx: 0, tx: 0 }
    result[u] = {
      ip: d.address, dns: d.dns.join(","), server: d.server, iface: iface,
      allTraffic: d.allTraffic, routes: d.routes, hasStats: !!stats[iface], rx: s.rx, tx: s.tx,
      connectedSince: d.timestamp
    }
  }
  return result
}

// "10.8.0.0/24, 192.0.2.0/24 +3 more"
function formatRoutes(routes, cap) {
  var list = routes || []
  if (list.length === 0) return ""
  var max = cap || 3
  return list.slice(0, max).join(", ") + (list.length > max ? " +" + (list.length - max) + " more" : "")
}

function formatBytes(bytes) {
  var units = ["B", "KiB", "MiB", "GiB", "TiB"]
  var n = Math.max(0, Number(bytes) || 0), i = 0
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++ }
  return (i === 0 ? String(n) : n.toFixed(n < 10 ? 1 : 0)) + " " + units[i]
}

// Compact duration: "42s", "5m", "1h 12m", "2d 4h".
function formatDuration(totalSecs) {
  var secs = Math.max(0, Math.floor(totalSecs) || 0)
  var days = Math.floor(secs / 86400)
  var hours = Math.floor((secs % 86400) / 3600)
  var mins = Math.floor((secs % 3600) / 60)
  if (days > 0) return days + "d " + hours + "h"
  if (hours > 0) return hours + "h " + mins + "m"
  if (mins > 0) return mins + "m"
  return secs + "s"
}

if (typeof module !== "undefined") module.exports = {
  splitTerse: splitTerse,
  parseConnectionDetails: parseConnectionDetails,
  parseDeviceAddresses: parseDeviceAddresses,
  findInterface: findInterface,
  parseInterfaceStats: parseInterfaceStats,
  parseActiveDetails: parseActiveDetails,
  formatRoutes: formatRoutes,
  formatBytes: formatBytes,
  formatDuration: formatDuration
}
