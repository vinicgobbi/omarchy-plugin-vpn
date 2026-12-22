import QtQuick
import Quickshell
import Quickshell.Io

// The real VpnService, driven by flows.js: calls the functions it is told to
// and reports the public properties whenever they change.
ShellRoot {
  id: root
  readonly property var names: Quickshell.env("NAMES").split(",")

  function report() {
    var state = {}
    names.forEach(function(n) { if (typeof service[n] !== "function") state[n] = service[n] })
    console.info("EVENT state", encodeURIComponent(JSON.stringify(state)))
  }

  // Once the handler that changed it is done, never halfway through.
  function changed() { Qt.callLater(root.report) }

  Component.onCompleted: {
    names.forEach(function(n) { if (typeof service[n] !== "function") service[n + "Changed"].connect(root.changed) })
    report()
  }

  // The panel is open: every one of these flows starts from it.
  VpnService { id: service; refreshIntervalSec: 60; panelOpen: true }

  Process {
    running: true
    command: ["setpriv", "--pdeathsig", "TERM", "tail", "-n", "+1", "-f", Quickshell.env("TMP_DIR") + "/commands"]
    stdout: SplitParser {
      onRead: function(line) {
        var c = JSON.parse(line)
        service[c.fn].apply(service, c.args)
        root.report()
        console.info("EVENT done", c.id)
      }
    }
  }
}
