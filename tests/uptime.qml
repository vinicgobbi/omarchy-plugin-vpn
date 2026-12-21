import QtQuick
import Quickshell

// The real VpnService and the panel's way of showing the uptime, for
// uptime.test.js, which runs this as shell.qml in a temporary folder.
ShellRoot {
  VpnService {
    id: service
    refreshIntervalSec: 1
  }
  Item {
    Repeater {
      model: service.ovProfiles.filter(function(p) { return p.active })
      delegate: Text {
        required property var modelData
        text: service.formatUptime(modelData.connectedSince)
        onTextChanged: console.info("UPTIME", text)
      }
    }
  }
}
