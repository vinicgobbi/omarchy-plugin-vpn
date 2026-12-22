// Tells which lines printed by `nmcli monitor` are worth a refresh. Run it with
// LC_ALL=C: the lines are translated otherwise. Plain script: usable from QML
// (`import "lib/nmMonitor.js" as NmMonitor`) and from Node tests.

// Lines that never change which VPN profiles exist or which are up. A tunnel
// going up or down comes with device lines of its own.
var NOISE = [
  /^Connectivity is now '.*'$/,
  /^Hostname set to '.*'$/,
  /^Networkmanager is now in the '.*' state$/
]

// Anything not known to be noise counts, lines of unknown shape included: a
// refresh too many is cheap, a stale panel is the bug this exists to fix.
function isRelevant(line) {
  var text = String(line).trim()
  return text !== "" && !NOISE.some(function(pattern) { return pattern.test(text) })
}

if (typeof module !== "undefined") module.exports = { isRelevant: isRelevant }
