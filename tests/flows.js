// Drives the real VpnService through its public surface only, with a fake
// nmcli and tailscale: what the tests may read and call is what BarWidget.qml
// uses, so they hold however the service is built inside.
const fs = require("node:fs")
const path = require("node:path")
const { missing, start, sleep, REST } = require("./quickshell.js")

const NAMES = [...new Set(fs.readFileSync(path.join(__dirname, "../BarWidget.qml"), "utf8")
  .match(/\bservice\.[A-Za-z]+/g).map((m) => m.slice("service.".length)))]

const UUID = "11111111-2222-3333-4444-555555555555"
const NEEDS_SECRETS = "Error: Connection activation failed: Secrets were required, but not provided"

// Answers come from files of the run's folder; "<verb>.rc" and "<verb>.err"
// make an action fail, "hold" or "hold-<verb>" keeps it from ending. Calls are
// logged with their arguments kept apart. A command that matches the pattern
// in "hang" never ends; reads are then given up after 1 s, not 10.
const FAKE = `#!/bin/bash
cd "$TMP_DIR"
tool=\${0##*/}
printf -v args '\\x1f%s' "$@"
echo "$tool$args" >> calls # One write: several fakes run at once.
[[ -e hang && "$tool $*" == $(<hang) ]] && exec sleep 60
finish() { while [[ -e hold || -e hold-$1 ]]; do sleep 0.02; done; [[ -e $1.err ]] && cat "$1.err" >&2; [[ -e $1.rc ]] && exit "$(<"$1.rc")"; exit 0; }
if [[ $tool == tailscale ]]; then
  case "$*" in
    "status --json") cat status.json; [[ -e status.rc ]] && exit 1; exit 0 ;;
    "debug prefs") cat prefs.json; exit ;;
    *) finish "tailscale-$1" ;;
  esac
fi
case "$*" in
  monitor) exec -a "$MARK"monitor tail -n 0 -f /dev/null ;;
  "-t -f vpn.data "*) cat vpn.data; finish vpn.data ;;
  *"connection show") cat list; exit 0 ;;
  -t*) exit 0 ;;
esac
finish "$2"
`

const TIMEOUT = `#!/bin/bash
[[ -e "$TMP_DIR/hang" ]] && set -- "$1" "$2" 1 "\${@:4}"
exec ${path.join(REST, "timeout")} "$@"
`

async function open(t, files = {}) {
  // The fakes record their environment, so none of the caller's gets in.
  const none = Object.fromEntries(Object.keys(process.env).filter((n) => !/^(PATH|HOME|QT_.*)$/.test(n)).map((n) => [n, undefined]))
  const env = { ...none, LANG: "C.UTF-8", NAMES: NAMES.join(","), USER: "tester" }
  const run = start(t, "flows.qml", ["VpnService.qml", "lib", "watch"], env, (tmp) => {
    fs.mkdirSync(path.join(tmp, "bin"))
    for (const tool of ["nmcli", "tailscale"]) fs.writeFileSync(path.join(tmp, "bin", tool), FAKE, { mode: 0o755 })
    fs.writeFileSync(path.join(tmp, "bin/timeout"), TIMEOUT, { mode: 0o755 })
    env.XDG_RUNTIME_DIR = path.join(tmp, "run")
    fs.mkdirSync(env.XDG_RUNTIME_DIR, { mode: 0o700 })
    const initial = { calls: "", commands: "", list: list(""), "vpn.data": "vpn.data:\n",
      "status.json": '{"BackendState":"Stopped"}', "prefs.json": '{"OperatorUser":"tester"}', ...files }
    for (const [name, content] of Object.entries(initial)) fs.writeFileSync(path.join(tmp, name), content)
  })
  const s = { run, dir: run.tmp, file: (name) => path.join(run.tmp, name) }
  s.put = (name, content) => fs.writeFileSync(s.file(name), content)
  s.read = (name) => fs.readFileSync(s.file(name), "utf8")
  s.fail = (verb, stderr, rc = 4) => { s.put(verb + ".err", stderr); s.put(verb + ".rc", String(rc)) }
  s.hold = () => s.put("hold", "")
  s.release = () => fs.rmSync(s.file("hold"))
  s.succeed = (verb) => { for (const end of [".err", ".rc"]) fs.rmSync(s.file(verb + end), { force: true }) }

  s.state = () => {
    const last = run.events.filter((e) => e.name === "state").at(-1)
    return last && JSON.parse(decodeURIComponent(last.what))
  }
  // Waits for the state to match and returns it.
  s.wait = async (what, condition, ms = 5000) => {
    await run.until(what, () => s.state() && condition(s.state()), ms)
    return s.state()
  }
  // Calls a public function; returns the state it left at once.
  let calls = 0
  s.call = async (fn, ...args) => {
    if (!NAMES.includes(fn)) throw new Error(fn + " is not used by BarWidget.qml")
    const id = String(++calls)
    fs.appendFileSync(s.file("commands"), JSON.stringify({ id, fn, args }) + "\n")
    await run.until(fn + " is called", () => run.events.some((e) => e.name === "done" && e.what === id), 5000)
    const done = run.events.findIndex((e) => e.name === "done" && e.what === id)
    return JSON.parse(decodeURIComponent(run.events.slice(0, done).filter((e) => e.name === "state").at(-1).what))
  }
  // Refreshes until the state matches: Tailscale skips a refresh asked for
  // while the one before is still reading.
  s.refresh = async (what, condition) => {
    for (let i = 0; i < 50 && !condition(s.state()); i++) {
      await s.call("refresh")
      await sleep(100)
    }
    return s.wait(what, condition)
  }

  const all = () => s.read("calls").split("\n").slice(0, -1).map((l) => l.split("\x1f"))
  const reads = (c) => ["monitor", "-t", "status", "debug"].includes(c[1])
  let seen = 0
  // The commands that change something, since the last time this was asked.
  s.actions = () => {
    const actions = all().filter((c) => !reads(c))
    const fresh = actions.slice(seen)
    seen = actions.length
    return fresh
  }

  await s.wait("the first status", (v) => v.ovProfiles.length > 0 && v.tailscaleDetail !== "Checking…", 15000)
  return s
}

function list(state) {
  return `${UUID}:Example VPN:vpn:${state === "activated" ? "eth0" : ""}:${state}\n`
}

module.exports = { missing, open, list, UUID, NEEDS_SECRETS }
