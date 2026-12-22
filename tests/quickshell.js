// Runs a QML file of this folder in an offscreen Quickshell and collects its
// "EVENT <name> <what>" log lines. Quickshell imports nothing from outside its
// config folder, so the files it needs are copied beside it.
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { spawn, spawnSync } = require("node:child_process")
const { setTimeout: sleep } = require("node:timers/promises")

const missing = spawnSync("qs", ["--version"]).error ? "needs Quickshell" : false

// Everything on the PATH but the tools that are faked, so that a test never
// finds the real ones.
const REST = fs.mkdtempSync(path.join(os.tmpdir(), "vpn-plugin-path-"))
process.on("exit", () => fs.rmSync(REST, { recursive: true, force: true }))
const linked = new Set(["nmcli", "tailscale"])
for (const dir of missing ? [] : process.env.PATH.split(":").filter((d) => fs.existsSync(d))) {
  for (const name of fs.readdirSync(dir)) {
    if (linked.has(name) || name.startsWith("omarchy")) continue
    linked.add(name)
    fs.symlinkSync(path.join(dir, name), path.join(REST, name))
  }
}

// Kills the processes started for the run in this folder; returns how many.
function kill(tmp) {
  return fs.readdirSync("/proc").filter((pid) => {
    try {
      if (!fs.readFileSync(`/proc/${pid}/environ`, "utf8").split("\0").includes("TMP_DIR=" + tmp)) return false
      process.kill(Number(pid), "SIGKILL")
      return true
    } catch { return false } // Not a process, not ours, or gone.
  }).length
}

function start(t, qml, copies, env, prepare) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vpn-plugin-test-"))
  fs.copyFileSync(path.join(__dirname, qml), path.join(tmp, "shell.qml"))
  for (const file of copies) fs.cpSync(path.join(__dirname, "..", file), path.join(tmp, path.basename(file)), { recursive: true })
  if (prepare) prepare(tmp)
  // Its processes are found by this name.
  const mark = path.basename(tmp) + "-"
  const run = { tmp, mark, events: [], log: "" }
  const qs = spawn("qs", ["-p", tmp, "--no-color"], {
    env: {
      ...process.env, PATH: path.join(tmp, "bin") + ":" + REST, MARK: mark, TMP_DIR: tmp,
      QT_QPA_PLATFORM: "offscreen", QT_QUICK_BACKEND: "software", QT_QPA_PLATFORMTHEME: "", ...env
    }
  })
  run.kill = (signal = "SIGKILL") => qs.kill(signal)
  t.after(async () => {
    // One that was only just starting is not told of the shell's end, and would
    // look for its command where the fakes no longer are.
    while (kill(tmp)) await sleep(5)
    fs.rmSync(tmp, { recursive: true, force: true })
  })
  let rest = ""
  const read = (chunk) => {
    run.log += chunk
    const lines = (rest + chunk).split("\n")
    rest = lines.pop()
    for (const line of lines) {
      const m = /EVENT (\S+) (\S+)/.exec(line)
      if (m) run.events.push({ name: m[1], what: m[2], at: Date.now() })
    }
  }
  qs.stdout.on("data", read)
  qs.stderr.on("data", read)
  run.alive = (name) => Number(spawnSync("pgrep", ["-fc", "^" + mark + name]).stdout.toString())
  // Resolves to the milliseconds it took, or throws with the log.
  run.until = async (what, condition, ms) => {
    const from = Date.now()
    while (!condition()) {
      if (Date.now() - from > ms) throw new Error("not within " + ms + " ms: " + what + "\n" + run.log)
      await sleep(20)
    }
    return Date.now() - from
  }
  return run
}

module.exports = { missing, start, sleep, REST }
