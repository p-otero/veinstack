// node --no-warnings src/web/check/disk-warning.mjs VSTACK_EXE [FOLDER] : what happens when a disk has little free or loses it fast, with the
// real program, `vstack serve`, an invented T3 Code and an invented history. It asks Windows how much is free and reads nothing else of the
// disk: nobody watches it here. With FOLDER, what was said by command and what each chat got are left there.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statfsSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { sleep, until } from "./browser.mjs"
import { freePort } from "./harbour.mjs"
import { assert, same } from "./person.mjs"

const exe = resolve(process.argv[2]), keep = process.argv[3], GB = 2 ** 30, MINUTE = 60_000, HOUR = 60 * MINUTE
const top = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-low-")))
const disk = top[0].toUpperCase(), { bavail, blocks, bsize } = statfsSync(`${disk}:\\`), free = bavail * bsize, total = blocks * bsize
/** A limit that this disk is under, whatever it has. */
const over = Math.floor(free / GB) + 30
assert(over * GB < total, `${disk}: has enough used for the check`)
if (keep) mkdirSync(keep, { recursive: true })
const note = (name, text) => keep && appendFileSync(join(keep, name), `${text}\n\n`)
const has = (text, ...parts) => { for (const part of parts) assert(text.includes(part), `it says ${part}`, text) }

/** A home with one project, whose `out` grew 24 GB in the last hour while an agent worked there. */
const place = (name, prefix) => {
  const dir = join(top, name), home = join(dir, "home"), app = join(dir, "harbour works"), state = join(dir, "t3/statev2.sqlite"), log = join(dir, "sent.jsonl")
  const put = (file, text) => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), text) }
  const env = { ...process.env, VSTACK_HOME: home, NF_HOME: join(dir, "nf"), LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: state, NF_T3_STATE: join(dir, "none"), VSTACK_T3_CLI: join(dir, "bin/t3.cmd"), VSTACK_PI_SESSIONS: join(dir, "pi"), NF_PI_SESSIONS: join(dir, "pi"), VSTACK_OFFLINE: "1" }
  put("home/config.yaml", "serve:\n  autoStart: false\n")
  put("harbour works/tide.txt", "low\n")
  put("t3/environment-id", "here")
  put("bin/t3.cmd", `@"${process.execPath}" "%~dp0t3.mjs" %*\r\n`)
  put("bin/t3.mjs", `import { appendFileSync, readFileSync } from "node:fs"
const args = process.argv.slice(2), text = readFileSync(0, "utf8")
appendFileSync(${JSON.stringify(log)}, JSON.stringify({ args, cwd: process.cwd(), text }) + "\\n")
console.log(JSON.stringify(args[1] === "start" ? { threadId: "thread:fresh", runId: "r" } : { threadId: args.at(-2), messageId: "m", runId: "r", delivery: "started" }))
`)
  const git = (...args) => execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", "-c", "core.autocrlf=false", ...args], { cwd: app, stdio: "ignore" })
  git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-qm", "low tide")
  const t3 = new DatabaseSync(state)
  t3.exec(`CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, title TEXT, created_at TEXT, archived_at TEXT, deleted_at TEXT, payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_messages (message_id TEXT, thread_id TEXT, run_id TEXT, role TEXT, created_at TEXT, updated_at TEXT, payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_runs (run_id TEXT, thread_id TEXT, ordinal INTEGER, status TEXT, requested_at TEXT, completed_at TEXT, payload_json TEXT);`)
  const now = Date.now(), iso = new Date(now).toISOString()
  for (const [id, title] of [["chat:harbour", "Harbour"], ["chat:mason", "Build the quay"]]) t3.prepare("INSERT INTO orchestration_v2_projection_threads VALUES (?, ?, ?, NULL, NULL, '{}')").run(id, title, iso)
  t3.prepare("INSERT INTO orchestration_v2_projection_runs VALUES ('r1', 'chat:mason', 1, 'running', ?, NULL, '{}')").run(iso)
  t3.close()
  const run = (args, thread = "") => spawnSync(exe, args, { cwd: app, encoding: "utf8", env: { ...env, T3CODE_THREAD_ID: thread } })
  const did = (args, thread) => { const ran = run(args, thread); assert(ran.status === 0, `vstack ${args.join(" ")}`, ran.stderr + ran.stdout); return ran.stdout }
  did(["init", "--name", "Harbour works", "--prefix", prefix], "chat:harbour"); did(["coordinate"], "chat:harbour")
  did(["task", "add", "--title", "Build the quay", "--goal", "It holds", "--acceptance", "It holds"], "chat:harbour")
  did(["attempt", "start", `${prefix}-001`, "--kind", "implementation", "--mechanism", "delegate_task", "--provider", "codex", "--model", "gull-5", "--reason", "check"], "chat:harbour")
  did(["attempt", "update", `${prefix}-001-A1`, "--thread-id", "chat:mason", "--worktree", app], "chat:harbour")

  /** What the engine would have written: how much was free half an hour ago and what grew since. */
  const grew = (path, before = free + 25 * GB) => {
    mkdirSync(join(home, "disk"), { recursive: true })
    const db = new DatabaseSync(join(home, "disk/history.db")), at = Date.now()
    db.exec("CREATE TABLE IF NOT EXISTS space (disk TEXT NOT NULL, at INTEGER NOT NULL, free INTEGER NOT NULL, total INTEGER NOT NULL, PRIMARY KEY (disk, at)) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS moved (disk TEXT NOT NULL, span TEXT NOT NULL, start INTEGER NOT NULL, path TEXT NOT NULL, bytes INTEGER NOT NULL, PRIMARY KEY (disk, span, start, path)) WITHOUT ROWID; DELETE FROM space; DELETE FROM moved")
    db.prepare("INSERT INTO space VALUES (?, ?, ?, ?)").run(disk, at - 30 * MINUTE, Math.round(before), total)
    db.prepare("INSERT INTO moved VALUES (?, 'hour', ?, ?, ?)").run(disk, at - (at % HOUR), path, 24 * GB)
    db.close()
  }
  const sent = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [])
  /** `vstack serve` looks at once and then every minute, so each round here is one of its own. */
  const served = async (body) => {
    const port = await freePort(), server = spawn(exe, ["serve", "--port", String(port)], { cwd: app, env: { ...env, T3CODE_THREAD_ID: "" }, stdio: "ignore" })
    try {
      await until("the board to answer", async () => { try { return (await fetch(`http://127.0.0.1:${port}/api/health`)).ok } catch { return false } }, 20_000)
      return await body(`http://127.0.0.1:${port}`)
    } finally { server.kill(); await new Promise((done) => (server.exitCode === null && server.signalCode === null ? server.once("exit", done) : done())) }
  }
  const byMcp = async (...commands) => {
    const server = spawn(exe, ["mcp"], { cwd: app, env: { ...env, T3CODE_THREAD_ID: "" } })
    let out = ""
    server.stdout.on("data", (bytes) => { out += bytes })
    const say = (own) => server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...own })}\n`)
    say({ id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "check", version: "1" } } }); say({ method: "notifications/initialized" })
    say({ id: 2, method: "tools/call", params: { name: "run", arguments: { commands } } })
    const line = await until("the answer by MCP", () => out.split("\n").find((own) => own.includes('"id":2') && own.includes('"result"')), 15_000)
    server.stdin.end()
    const { result } = JSON.parse(line)
    assert(!result.isError, "the MCP does it", result)
    return result.content.map((own) => own.text).join("\n")
  }
  return { app, did, run, grew, sent, served, byMcp, name, prefix, reaction: () => JSON.parse(did(["disk", "watch", "--json"])).lastReaction }
}
/** Longer than a look takes, so that what it did not send by then it does not send. */
const aWhile = () => sleep(2500)

const stories = {
  async "the same warning by command, by MCP and on the board, and nobody is written to"() {
    const own = place("seen", "SN"), out = join(own.app, "out")
    own.did(["disk", "watch", "--warn-under", "0"])
    same(JSON.parse(own.did(["disk", "--json"])).low, null, "no warning without a reason")
    own.grew(out)
    const text = own.did(["disk"]), low = JSON.parse(own.did(["disk", "--json"])).low
    note("by-command.txt", `> vstack disk\n${text}\n> vstack disk --json   (low)\n${JSON.stringify(low, null, 2)}`)
    has(text.split("\n")[0], "space goes fast: ", `free in ${disk}`, `${out} grew 24.0 GB in the last hour`, "at work there: SN-001")
    same([low.disk, low.fast, low.grew.path, low.grew.bytes, low.grew.chat.task, low.grew.chat.working], [disk, true, out, 24 * GB, "SN-001", true], "what --json says")
    has(own.did(["status"], "chat:harbour"), "space goes fast: ")
    const steady = ({ at: _, free: __, then: ___, ...rest }) => rest
    same(steady(JSON.parse(await own.byMcp(["disk", "--json"])).low), steady(low), "by MCP it is the same")
    await own.served(async (url) => {
      same(steady((await (await fetch(`${url}/api/disk/low`)).json()).low), steady(low), "and on the board")
      await aWhile()
    })
    same([own.sent(), own.reaction()], [[], null], "with only the notice nobody is written to")
    own.did(["disk", "watch", "--warn-drop", "26"])
    same(JSON.parse(own.did(["disk", "--json"])).low, null, "less than what was chosen is no warning")
  },
  async "the chat that coordinates is told once, and again when little is left"() {
    const own = place("told", "TL"), out = join(own.app, "out")
    own.grew(out)
    own.did(["disk", "watch", "--warn-under", "0"])
    has(await own.byMcp(["disk", "watch", "--when-low", "coordinator"]), "vstack serve tells the chat that coordinates")
    await own.served(() => until("the coordinator to be told", () => own.sent().length === 1 && own.reaction(), 10_000))
    const [first] = own.sent()
    note("to-the-coordinator.txt", first.text)
    same(first.args, ["thread", "send", "--json", "chat:harbour", "-"], "who gets it")
    has(first.text, "[VeinStack] Disk: ", "space goes fast", `${out} grew 24.0 GB`, "TL-001", "Delete, move and stop nothing")
    same([own.reaction().to, own.reaction().project, own.reaction().thread, own.reaction().why], ["coordinator", "Harbour works", "chat:harbour", null], "and it is known that it was")
    await own.served(aWhile)
    same(own.sent().length, 1, "another server does not say it again")
    own.did(["disk", "watch", "--warn-under", String(over)])
    await own.served(() => until("to be told that little is left", () => own.sent().length === 2, 10_000))
    has(own.sent()[1].text, "little space: ", `vstack warns under ${over}.0 GB`)
    note("to-the-coordinator.txt", own.sent()[1].text)
  },
  async "a chat opens to look into it, in the project, also for a folder of nobody"() {
    const own = place("opened", "OP")
    own.grew(`${disk}:\\Loose ropes`)
    own.did(["disk", "watch", "--warn-under", String(over), "--when-low", "thread"])
    await own.served(() => until("a chat to be opened", () => own.sent().length === 1 && own.reaction(), 10_000))
    const [first] = own.sent()
    note("the-new-chat.txt", first.text)
    same([first.args, first.cwd], [["thread", "start", "--json", "--local", ".", "-"], own.app], "how and where it opens")
    has(first.text, "[VeinStack] Disk: ", `${disk}:\\Loose ropes grew 24.0 GB`, "Only reading")
    has(own.did(["disk", "watch"]), "a chat was opened in Harbour works")
    note("by-command.txt", `> vstack disk watch\n${own.did(["disk", "watch"])}`)
    await own.served(aWhile)
    same(own.sent().length, 1, "it is opened once")
  },
}

let wrong = 0
await Promise.all(Object.entries(stories).map(async ([name, story]) => {
  const start = Date.now()
  try { await story(); console.log(`ok   ${name} (${Date.now() - start} ms)`) } catch (error) { wrong++; console.log(`FAIL ${name}: ${error.message}`) }
}))
rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
process.exit(wrong ? 1 : 0)
