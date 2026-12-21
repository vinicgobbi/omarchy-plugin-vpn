import QtQuick
import Quickshell

// Scenarios for commandWatcher.test.js, which reads the log lines and looks
// for the processes by their MARK name. It runs as shell.qml in a temporary
// folder, beside a copy of CommandWatcher.qml.
ShellRoot {
  id: root
  readonly property string mark: Quickshell.env("MARK")

  component Case: CommandWatcher {
    property string name
    active: true
    debounceMs: 100
    stableMs: 300
    minBackoffMs: 100
    maxBackoffMs: 400
    onChanged: console.info("EVENT", name, "changed")
    onStartedAtChanged: console.info("EVENT", name, "started")
    onHealthyChanged: console.info("EVENT", name, healthy ? "healthy" : "unhealthy")
  }
  function idle(name) { return ["bash", "-c", "exec -a \"$0\" sleep 60", root.mark + name] }

  Case {
    name: "burst"
    environment: ({ WORD: "hit" })
    filter: function(line) { return line === "hit" }
    command: ["bash", "-c", "sleep 0.5; for i in {1..20}; do echo $WORD; done; sleep 0.5; echo noise; exec sleep 60"]
  }
  Case { name: "dies"; command: ["sleep", "0.5"] }
  Case { name: "fails"; command: ["false"] }
  Case { name: "missing"; command: ["no-such-command-here"] }
  Case {
    name: "recovers"
    command: ["bash", "-c", "[[ -e $0 ]] && exec sleep 60; : > \"$0\"", Quickshell.env("TMP_DIR") + "/flag"]
  }
  Case { id: stopped; name: "stopped"; command: root.idle("stopped") }
  Case { id: toggled; name: "toggled"; command: root.idle("toggled") }
  Loader { id: loader; sourceComponent: Case { name: "destroyed"; command: root.idle("destroyed") } }

  Timer {
    interval: 1000
    running: true
    onTriggered: {
      stopped.active = false
      toggled.active = false
      toggled.active = true
      loader.active = false
      console.info("EVENT test acted")
    }
  }
}
