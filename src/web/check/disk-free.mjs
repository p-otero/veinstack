// node --no-warnings src/web/check/disk-free.mjs VSTACK_EXE [COPIES] [--pc FOLDER] : that `vstack disk free` and its MCP answer at once with
// what is known while a process apart looks, and that stopping whoever asks, or the look itself, leaves nothing blocked. Everything is
// invented: a repository with its worktrees, a T3 Code and the folders of a person. --pc keeps them in FOLDER, or uses those that are there.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { sleep, until } from "./browser.mjs"
import { freePort } from "./harbour.mjs"
import { assert, same } from "./person.mjs"

const words = process.argv.slice(2), at = words.indexOf("--pc"), kept = at < 0 ? "" : resolve(words.splice(at, 2)[1])
const exe = resolve(words[0]), COPIES = Number(words[1] ?? 40), LIMIT = 5, HOUR = 3_600_000
const top = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-free-")))
const pc = kept || join(top, "pc"), home = join(top, "home"), user = join(pc, "user"), local = join(user, "AppData", "Local"), temp = join(local, "Temp")
const trees = join(pc, "t3", "worktrees", "lumen"), state = join(pc, "t3", "userdata", "statev2.sqlite")
const put = (file, text) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text) }

const build = () => {
  const repo = join(pc, "lumen"), git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", "-c", "core.autocrlf=false", ...args], { cwd, stdio: "ignore" })
  put(join(repo, ".gitignore"), "node_modules/\n"); put(join(repo, "package.json"), "{}"); put(join(repo, "pnpm-lock.yaml"), "x")
  git(repo, "init", "-q", "-b", "main"); git(repo, "add", "-A"); git(repo, "commit", "-qm", "First")
  for (let copy = 0; copy < COPIES; copy++) {
    const tree = join(trees, `copy-${copy}`)
    git(repo, "worktree", "add", "-q", "--detach", tree)
    for (let file = 0; file < 20; file++) put(join(tree, "node_modules", `p${file}`, "index.js"), "x")
  }
  for (let folder = 0; folder < COPIES * 25; folder++) for (const part of ["a", "b"]) put(join(temp, `t${folder}`, part, "x.txt"), "x")
  mkdirSync(dirname(state), { recursive: true })
  const t3 = new DatabaseSync(state)
  t3.exec("CREATE TABLE projection_projects (project_id TEXT, workspace_root TEXT, deleted_at TEXT); CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, project_id TEXT, deleted_at TEXT, archived_at TEXT, payload_json TEXT)")
  t3.prepare("INSERT INTO projection_projects VALUES ('p', ?, NULL)").run(repo)
  t3.close()
}
if (!existsSync(state)) build()
mkdirSync(home)

const env = {}
for (const [name, value] of Object.entries(process.env)) if (!/^(T3|CLAUDE|CODEX|VSTACK|NF_|AI_AGENT|USERPROFILE$|LOCALAPPDATA$|TEMP$|TMP$)/i.test(name)) env[name] = value
Object.assign(env, { VSTACK_HOME: home, NF_HOME: join(top, "nf"), USERPROFILE: user, LOCALAPPDATA: local, TEMP: temp, TMP: temp, VSTACK_T3_STATE: state, NF_T3_STATE: join(top, "none"), VSTACK_PI_SESSIONS: join(top, "pi"), NF_PI_SESSIONS: join(top, "pi"), VSTACK_OFFLINE: "1" })
put(join(home, "config.yaml"), "serve:\n  autoStart: false\n")

const powershell = (script, more = {}) => spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", env: { ...process.env, ...more } })
const LOOKERS = `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq $env:CHECK_EXE -and $_.CommandLine -match '--look=' } | ForEach-Object ProcessId`
/** The processes that look, of this program alone. */
const lookers = () => powershell(LOOKERS, { CHECK_EXE: exe }).stdout.trim().split(/\s+/).filter(Boolean).map(Number)
const list = join(home, "disk", "free.json"), known = () => JSON.parse(readFileSync(list, "utf8")).looked_at
const looking = () => until("the look to start", async () => { const own = lookers(); return own.length && own }, 60_000)
const stopLook = async () => { for (const pid of lookers()) try { process.kill(pid) } catch {} ; await until("the look to end", async () => !lookers().length, 20_000) }

const say = (what, seconds) => console.log(`${what}: ${seconds.toFixed(2)} s`)
const ask = (...more) => new Promise((done) => {
  const from = Date.now(), child = spawn(exe, ["disk", "free", ...more], { env, cwd: pc, stdio: ["ignore", "pipe", "pipe"] })
  let out = ""
  child.stdout.on("data", (part) => (out += part)); child.stderr.on("data", (part) => (out += part))
  child.on("close", (code) => done({ seconds: (Date.now() - from) / 1000, code, out }))
})
const soon = (what, got) => { say(what, got.seconds); assert(got.code === 0 && got.seconds < LIMIT, `${what}: under ${LIMIT} s`, got.out); return got.out }

/** What was known 7 hours ago: the copies, and a folder of Temp that can go. */
const OLD = "old-quay", AGO = 7 * HOUR
const writeOld = () => {
  put(join(temp, OLD, "x.txt"), "x")
  const copies = readdirSync(trees).map((name) => ({ name, path: join(trees, name), why: "recent", said: "it has changed in the last 2 days", bytes: null, lone: [], lones: 0 }))
  const thing = { id: "quay", group: "temp", name: "Old quay", place: "1 thing in Temp", path: temp, why: "Still for 9 days", back: "", bytes: 1, count: 1 }
  put(list, JSON.stringify({ looked_at: Date.now() - AGO, failed: null, found: [{ thing, paths: [join(temp, OLD)], restore: "", within: "", half: false }], kept: [{ group: "agents", why: "recent", count: copies.length, bytes: null }], copies, latest: 0 }))
  powershell(`$old = (Get-Date).AddDays(-9); Get-Item $env:CHECK_OLD, (Join-Path $env:CHECK_OLD 'x.txt') | Sort-Object { -$_.FullName.Length } | ForEach-Object { $_.CreationTime = $old; $_.LastWriteTime = $old }`, { CHECK_OLD: join(temp, OLD) })
}

/** As T3 Code ends an agent: everything in its job object dies with it. */
const IN_JOB = `Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class Job {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr a, string n);
  [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr j, int c, byte[] i, int l);
  [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  public static bool Enter() { var info = new byte[144]; BitConverter.GetBytes(0x2000).CopyTo(info, 16); var job = CreateJobObject(IntPtr.Zero, null); return SetInformationJobObject(job, 9, info, 144) && AssignProcessToJobObject(job, GetCurrentProcess()); }
}
'@
if (-not [Job]::Enter()) { exit 9 }
$witness = Start-Process ping.exe '-n 300 127.0.0.1' -WindowStyle Hidden -PassThru
& $env:CHECK_EXE disk free | Out-Null
Write-Output "$($witness.Id) $LASTEXITCODE"
[Console]::Out.Flush()
Start-Sleep 300`
const askInJob = () => new Promise((done) => {
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", IN_JOB], { env: { ...env, CHECK_EXE: exe }, cwd: pc, stdio: ["ignore", "pipe", "pipe"] })
  let out = ""
  child.stdout.on("data", (part) => { out += part; if (out.includes("\n")) done({ child, out: out.trim() }) })
  child.stderr.on("data", (part) => (out += part)); child.on("close", () => done({ child, out }))
})
const lives = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }

const mcp = async () => {
  const child = spawn(exe, ["mcp"], { env, cwd: pc, stdio: ["pipe", "pipe", "ignore"] }), waiting = {}
  let buffer = ""
  child.stdout.on("data", (part) => { buffer += part; for (let end; (end = buffer.indexOf("\n")) >= 0; buffer = buffer.slice(end + 1)) { const got = JSON.parse(buffer.slice(0, end)); waiting[got.id]?.(got) } })
  const call = (id, method, params) => new Promise((done) => { waiting[id] = done; child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`) })
  await call(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "1" } })
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  return { child, run: async (id, ...commands) => { const from = Date.now(), got = await call(id, "tools/call", { name: "run", arguments: { commands } }); return { code: 0, seconds: (Date.now() - from) / 1000, out: got.result.content.map((part) => part.text).join("") } } }
}

let server
try {
  const copies = readdirSync(trees).length
  console.log(`${copies} invented copies and ${readdirSync(temp).length} things in Temp`)

  const agent = await mcp(), never = soon("MCP, nobody has looked yet", await agent.run(2, ["disk", "free", "--json"]))
  assert(never.includes('"looked_at":null') && never.includes('"doing":{"deleting":false'), "it is not known and a look goes on", never)
  agent.child.kill()
  const first = await looking()
  same(first.length, 1, "the look goes on without who asked")
  const five = await Promise.all([1, 2, 3, 4, 5].map(() => ask()))
  for (const got of five) assert(soon("one of five at once", got).includes("not known yet") && !got.out.includes("0 B"), "it does not say zero", got.out)
  await sleep(3_000)
  const shared = lookers()
  assert(shared.length <= 1, "five questions share one look", shared)

  await stopLook()
  assert(!existsSync(list) || copies < 100, "a look that is killed leaves no list")
  writeOld()
  const old = soon("a list of 7 hours ago", await ask())
  assert(old.includes("looked 7h ago") && old.includes("looking again now") && old.includes("Old quay"), "it says what was known, of when, and that it is looked at again", old)
  await looking(); await stopLook()
  assert(Date.now() - known() >= AGO, "the look that was killed leaves the list as it was")

  const job = await askInJob(), [witness, code] = job.out.split(" ").map(Number)
  same(code, 0, "who asks in the job of an agent gets its answer")
  await looking()
  job.child.kill()
  await until("the job to end", async () => !lives(witness), 10_000)
  assert(lookers().length === 1 || known() > Date.now() - HOUR, "the look outlives the job of the agent")
  await stopLook()

  // The board sees a look that is not its own, and deletes without waiting for its end.
  const port = await freePort(), base = `http://127.0.0.1:${port}`
  server = spawn(exe, ["serve", "--port", String(port)], { env, cwd: pc, stdio: "ignore" })
  await until("the board to answer", async () => { try { return (await fetch(`${base}/api/health`)).ok } catch { return false } }, 30_000)
  const token = (await (await fetch(`${base}/`)).text()).match(/"token":"([^"]+)"/)[1]
  const api = async (way = "", body) => (await fetch(`${base}/api/disk/free${way}`, body ? { method: "POST", headers: { "content-type": "application/json", "x-vstack-board-token": token, origin: base }, body: JSON.stringify(body) } : {})).json()
  writeOld()
  const doing = join(home, "disk", "free-doing.json")
  rmSync(doing, { force: true })
  soon("with --again", await ask("--again"))
  // Asked before, the board would look by itself.
  await until("the look to say how far it is", async () => existsSync(doing), 60_000)
  const shown = await api()
  assert(shown.doing && !shown.doing.deleting && shown.things.length === 1, "the board shows the look of another process", shown)
  console.log(`the board says: ${JSON.stringify(shown.doing)}`)
  const from = Date.now()
  const taken = await api("/delete", { ids: ["quay"] })
  assert(taken.doing?.deleting, "the board takes the deletion", taken)
  let gone
  await until("the deletion to end", async () => { gone = await api(); return gone.gone.length || gone.failed }, 60_000).catch((error) => { throw Error(`${error.message}: ${JSON.stringify({ doing: gone.doing, failed: gone.failed })}`) })
  say("the board deletes during a look", (Date.now() - from) / 1000)
  assert(Date.now() - known() >= AGO, "the look left without writing its list")
  assert(!gone.failed && gone.gone[0].stayed === "" && gone.gone[0].count === 1 && !existsSync(join(temp, OLD)), "it goes, and nobody is told that it is busy", gone)
  server.kill(); server = undefined

  if (!kept) {
    await stopLook()
    soon("once more", await ask("--again"))
    const since = Date.now(), before = known()
    await until("the look to end", async () => known() > before, 180_000)
    say("the look itself", (Date.now() - since) / 1000)
    const last = soon("after the look", await ask("--json")), told = JSON.parse(last)
    assert(told.doing === null && told.kept.some((one) => one.group === "agents" && one.count === copies), "what was found is there, every copy of it", last)
  }
  console.log("disk free: all well")
} finally {
  server?.kill()
  await stopLook()
  await sleep(500)
  rmSync(top, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
