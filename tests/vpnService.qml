import QtQuick
import Quickshell

// The real VpnService, against the fake nmcli of vpnService.test.js.
ShellRoot {
  id: root
  // What a refresh finds open: "panel"; "dialog", the credentials one in an open
  // panel; or "gone", one of a profile that no longer exists in a closed panel.
  readonly property string opened: Quickshell.env("OPENED")

  VpnService {
    id: service
    refreshIntervalSec: Number(Quickshell.env("INTERVAL"))
    panelOpen: root.opened === "dialog" || root.opened === "panel"
    credDialogOpen: root.opened === "dialog" || root.opened === "gone"
    credUuid: root.opened === "gone" ? "99999999-2222-3333-4444-555555555555" : ""
    onOvProfilesChanged: console.info("EVENT model",
      ovProfiles.map(function(p) { return p.active ? "up" + (p.device ? ":" + p.device : "") : p.connecting ? "connecting" : "down" }).join() || "empty")
    onCredDialogOpenChanged: console.info("EVENT dialog", credDialogOpen ? "open" : "closed")
  }
  Timer { interval: 1500; running: root.opened === "dialog"; onTriggered: service.cancelCredentials() }
}
