import QtQuick
import Quickshell

// The real VpnService, against the fake nmcli of vpnService.test.js.
ShellRoot {
  VpnService {
    id: service
    refreshIntervalSec: Number(Quickshell.env("INTERVAL"))
    panelOpen: Quickshell.env("DIALOG") === "1"
    credDialogOpen: Quickshell.env("DIALOG") === "1"
    onOvProfilesChanged: console.info("EVENT model",
      ovProfiles.map(function(p) { return p.active ? "up" + (p.device ? ":" + p.device : "") : p.connecting ? "connecting" : "down" }).join() || "empty")
    onCredDialogOpenChanged: console.info("EVENT dialog", credDialogOpen ? "open" : "closed")
  }
  Timer { interval: 1500; running: true; onTriggered: service.cancelCredentials() }
}
