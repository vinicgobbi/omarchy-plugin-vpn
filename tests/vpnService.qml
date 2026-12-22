import QtQuick
import Quickshell

// The real VpnService, against the fake nmcli of vpnService.test.js.
ShellRoot {
  id: root
  // What a refresh finds open: "panel", or "dialog", the credentials one in it.
  readonly property string opened: Quickshell.env("OPENED")

  VpnService {
    id: service
    refreshIntervalSec: Number(Quickshell.env("INTERVAL"))
    panelOpen: root.opened !== ""
    credDialogOpen: root.opened === "dialog"
    onOvProfilesChanged: console.info("EVENT model",
      ovProfiles.map(function(p) { return p.active ? "up" + (p.device ? ":" + p.device : "") : p.connecting ? "connecting" : "down" }).join() || "empty")
    onCredDialogOpenChanged: console.info("EVENT dialog", credDialogOpen ? "open" : "closed")
  }
  Timer { interval: 1500; running: root.opened === "dialog"; onTriggered: service.cancelCredentials() }
}
