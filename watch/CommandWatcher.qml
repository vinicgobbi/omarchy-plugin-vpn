import QtQuick
import Quickshell.Io

// Watcher contract (shared with PollWatcher): changed() means "something may
// have changed, please refresh"; active says whether the watcher should run;
// healthy is false when the strategy cannot work right now.
//
// Runs one long-lived command and turns its output lines into changed().
// Same shape as the shell's own Commons/InputDevices.qml: SplitParser for
// lines, onExited to restart, quick exits retried less and less often.
Item {
  id: root

  signal changed()
  property bool active: false
  // Down, or restarted after dying young and not yet up for stableMs: whoever
  // listens should fall back to polling meanwhile.
  readonly property bool healthy: active && proc.running && quickExits === 0

  property var command: []
  // Extra environment for the command, e.g. { LC_ALL: "C" } so that filter
  // sees untranslated lines.
  property var environment: ({})
  // filter(line) -> bool: whether this line is a change worth a refresh.
  property var filter: function(line) { return true }
  // One changed() per window, however many lines land in it. The window opens
  // at the first line, so a steady stream cannot postpone it forever, and a
  // line after it closes opens the next: the last state is never missed.
  property int debounceMs: 300
  // An exit sooner than this after start counts as a failure to start.
  property int stableMs: 1000
  property int minBackoffMs: 1000
  property int maxBackoffMs: 60000

  property real startedAt: 0
  property int quickExits: 0

  function sync() {
    if (root.active && root.command.length > 0) {
      if (!proc.running && !restart.running) proc.running = true
      return
    }
    settle.stop()
    restart.stop()
    recovered.stop()
    root.quickExits = 0
    proc.running = false
  }

  onActiveChanged: sync()
  onCommandChanged: sync()
  Component.onCompleted: sync()
  Component.onDestruction: {
    settle.stop()
    restart.stop()
    recovered.stop()
    proc.running = false
  }

  Process {
    id: proc
    // Quickshell cannot stop its children when it crashes or is killed;
    // setpriv has the kernel do it, as the shell's own watchers do.
    // It also makes a missing command exit like any other failure: Quickshell
    // emits no exited for a process that could not start.
    command: ["setpriv", "--pdeathsig", "TERM"].concat(root.command)
    environment: root.environment
    // Whatever happened while nothing was watching went unseen, so ask for a
    // refresh once a watch is up. One that failed at once waits until it has
    // stayed up, or every retry would cost a refresh.
    onRunningChanged: {
      if (!running) return
      root.startedAt = Date.now()
      if (root.quickExits === 0) settle.start()
      else recovered.restart()
    }
    stdout: SplitParser {
      onRead: function(line) {
        if (root.filter(String(line))) settle.start()
      }
    }
    onExited: {
      recovered.stop()
      if (!root.active) return
      root.quickExits = Date.now() - root.startedAt < root.stableMs ? root.quickExits + 1 : 0
      restart.interval = Math.min(root.maxBackoffMs, root.minBackoffMs * Math.pow(2, root.quickExits))
      restart.start()
    }
  }

  Timer {
    id: settle
    interval: root.debounceMs
    onTriggered: root.changed()
  }

  Timer {
    id: recovered
    interval: root.stableMs
    onTriggered: {
      if (!proc.running) return
      root.quickExits = 0
      settle.start()
    }
  }

  Timer {
    id: restart
    onTriggered: if (root.active) proc.running = true
  }
}
