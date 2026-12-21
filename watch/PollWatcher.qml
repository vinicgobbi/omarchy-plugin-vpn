import QtQuick

// Watcher contract (shared with CommandWatcher): changed() means "something
// may have changed, please refresh"; active says whether the watcher should
// run; healthy is false when the strategy cannot work right now. A timer can
// always work, so this one is the fallback for the others.
Timer {
  id: root

  signal changed()
  property bool active: false
  readonly property bool healthy: true
  property int intervalSec: 10

  interval: Math.max(1, intervalSec) * 1000
  repeat: true
  running: active
  onTriggered: root.changed()
}
