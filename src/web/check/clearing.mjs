// node src/web/check/clearing.mjs VSTACK_EXE [FOLDER] : how the chat of a coordinator starts clean by itself, with the real program and
// `vstack serve`, in invented projects with an invented T3 Code and a home of their own. The T3 Code is a script that keeps its chats as
// the real one does and refuses to empty a context while anything stands in the way. With FOLDER the first message of each chat is left there.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { sleep, until } from "./browser.mjs"
import { freePort } from "./harbour.mjs"
import { assert, same } from "./person.mjs"

const exe = resolve(process.argv[2]), keep = process.argv[3]
const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-clear-"))), home = join(dir, "home")
const put = (name, text) => { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), text) }
const state = join(dir, "t3/userdata/statev2.sqlite")
const env = { ...process.env, VSTACK_HOME: home, NF_HOME: join(dir, "nf"), LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: state, VSTACK_T3_CLI: join(dir, "bin/t3.cmd"), NF_T3_STATE: join(dir, "none"), VSTACK_PI_SESSIONS: join(dir, "pi"), NF_PI_SESSIONS: join(dir, "pi"), VSTACK_OFFLINE: "1" }
put("home/config.yaml", "serve:\n  autoStart: false\n")
put("t3/caches/harbour.json", JSON.stringify({ instanceId: "harbour", displayName: "harbour", enabled: true, installed: true, models: [{ slug: "gull-5", name: "Gull 5" }] }))
put("bin/t3.cmd", `@"${process.execPath}" --no-warnings "%~dp0t3.mjs" %*\r\n`)
put("bin/t3.mjs", `import { DatabaseSync } from "node:sqlite"
import { existsSync, readFileSync } from "node:fs"
const args = process.argv.slice(2), fresh = args.includes("--fresh"), thread = args.at(-2), text = readFileSync(0, "utf8")
if (existsSync(${JSON.stringify(join(dir, "closed-"))} + thread.split(":")[1])) { console.error("T3 Code server is not running"); process.exit(1) }
const db = new DatabaseSync(${JSON.stringify(state)}), id = String(process.hrtime.bigint()), now = new Date().toISOString()
db.exec("PRAGMA busy_timeout = 4000")
const own = JSON.parse(db.prepare("SELECT payload_json FROM orchestration_v2_projection_threads WHERE thread_id = ?").get(thread).payload_json)
const old = JSON.parse(db.prepare("SELECT payload_json FROM orchestration_v2_projection_provider_threads WHERE provider_thread_id = ?").get(own.activeProviderThreadId).payload_json)
const busy = db.prepare("SELECT 1 FROM orchestration_v2_projection_runs WHERE thread_id = ? AND status <> 'completed'").get(thread)
const asks = db.prepare("SELECT 1 FROM orchestration_v2_projection_runtime_requests WHERE thread_id = ? AND resolved_at IS NULL").get(thread)
if (busy || asks || old.pendingBackgroundTasks?.length) { console.error("lost: something stood in the way"); process.exit(3) }
if (fresh) {
  own.activeProviderThreadId = "context-" + id
  db.prepare("INSERT INTO orchestration_v2_projection_provider_threads VALUES (?, ?, 'x', '{}')").run(own.activeProviderThreadId, thread)
  db.prepare("UPDATE orchestration_v2_projection_threads SET payload_json = ? WHERE thread_id = ?").run(JSON.stringify(own), thread)
}
db.prepare("INSERT INTO orchestration_v2_projection_runs VALUES (?, ?, 9, 'running', ?, NULL, ?)").run("run-" + id, thread, now, JSON.stringify({ freshContext: fresh }))
db.prepare("INSERT INTO orchestration_v2_projection_messages VALUES (?, ?, ?, 'user', ?, ?, ?)").run("m-" + id, thread, "run-" + id, now, now, JSON.stringify({ createdBy: "agent", text }))
console.log(JSON.stringify({ threadId: thread, messageId: "m-" + id, runId: "run-" + id, delivery: "started" }))
`)

mkdirSync(dirname(state), { recursive: true })
const t3 = (use) => { const db = new DatabaseSync(state); try { db.exec("PRAGMA busy_timeout = 4000"); return use(db) } finally { db.close() } }
t3((db) => db.exec(`PRAGMA journal_mode = WAL;
  CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, title TEXT, created_at TEXT, archived_at TEXT, deleted_at TEXT, payload_json TEXT);
  CREATE TABLE orchestration_v2_projection_messages (message_id TEXT, thread_id TEXT, run_id TEXT, role TEXT, created_at TEXT, updated_at TEXT, payload_json TEXT);
  CREATE TABLE orchestration_v2_projection_runs (run_id TEXT, thread_id TEXT, ordinal INTEGER, status TEXT, requested_at TEXT, completed_at TEXT, payload_json TEXT);
  CREATE TABLE orchestration_v2_projection_subagents (subagent_id TEXT, thread_id TEXT, child_thread_id TEXT, started_at TEXT, payload_json TEXT);
  CREATE TABLE orchestration_v2_projection_turn_items (turn_item_id TEXT, thread_id TEXT, run_id TEXT, type TEXT, status TEXT, updated_at TEXT, payload_json TEXT);
  CREATE TABLE orchestration_v2_projection_provider_threads (provider_thread_id TEXT, thread_id TEXT, provider TEXT, payload_json TEXT);
  CREATE TABLE orchestration_v2_projection_provider_turns (provider_turn_id TEXT, thread_id TEXT, provider_thread_id TEXT, started_at TEXT, completed_at TEXT, payload_json TEXT);
  CREATE TABLE orchestration_v2_projection_runtime_requests (runtime_request_id TEXT, thread_id TEXT, kind TEXT, status TEXT, created_at TEXT, resolved_at TEXT);`))
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString()

/** A project and the chat that coordinates it. One provider says what its context holds while the turn goes on, the other once it ended. */
const chatOf = (name, prefix, live) => {
  const app = join(dir, name), thread = `chat:${name}`
  put(`${name}/tide.txt`, "low\n")
  const git = (...args) => execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", "-c", "core.autocrlf=false", ...args], { cwd: app, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
  git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-qm", "low tide")
  t3((db) => {
    db.prepare("INSERT INTO orchestration_v2_projection_threads VALUES (?, ?, ?, NULL, NULL, ?)").run(thread, name, ago(90), JSON.stringify({ activeProviderThreadId: `old-${name}`, modelSelection: { instanceId: live ? "harbour" : "reef", model: "gull-5" } }))
    db.prepare("INSERT INTO orchestration_v2_projection_provider_threads VALUES (?, ?, ?, '{}')").run(`old-${name}`, thread, live ? "harbour" : "reef")
  })
  const run = (who, args, input = "") => spawnSync(exe, args, { cwd: app, encoding: "utf8", input, env: { ...env, T3CODE_THREAD_ID: who } })
  const by = (who, args, input) => { const ran = run(who, args, input); assert(ran.status === 0, `vstack ${args.join(" ")}`, ran.stderr + ran.stdout); return ran }
  const own = {
    name, prefix, thread, git, app,
    did: (args, input) => by(thread, args, input).stdout,
    /** What it says of its own chat. */
    told: (args) => by(thread, args).stderr,
    by,
    refused: (args, why) => { const ran = run(thread, args); assert(ran.status !== 0 && ran.stderr.includes(why), `vstack ${args.join(" ")} says ${why}`, ran.stderr + ran.stdout) },
    context: () => t3((db) => JSON.parse(db.prepare("SELECT payload_json FROM orchestration_v2_projection_threads WHERE thread_id = ?").get(thread).payload_json).activeProviderThreadId),
    turn: (tokens, createdBy = "user", text = "sigue") => t3((db) => {
      const id = String(process.hrtime.bigint()), at = new Date().toISOString()
      db.prepare("INSERT INTO orchestration_v2_projection_runs VALUES (?, ?, 9, 'running', ?, NULL, '{}')").run(`run-${id}`, thread, at)
      db.prepare("INSERT INTO orchestration_v2_projection_messages VALUES (?, ?, ?, 'user', ?, ?, ?)").run(`m-${id}`, thread, `run-${id}`, at, at, JSON.stringify({ createdBy, text }))
      own.holds(tokens, db)
    }),
    holds: (tokens, db) => {
      const now = JSON.parse(db.prepare("SELECT payload_json FROM orchestration_v2_projection_threads WHERE thread_id = ?").get(thread).payload_json).activeProviderThreadId
      if (live) db.prepare("INSERT INTO orchestration_v2_projection_provider_turns VALUES (?, ?, ?, ?, NULL, ?)").run(`t-${process.hrtime.bigint()}`, thread, now, new Date().toISOString(), JSON.stringify({ tokenUsage: { usedTokens: tokens } }))
      else db.prepare("UPDATE orchestration_v2_projection_provider_threads SET payload_json = ? WHERE provider_thread_id = ?").run(JSON.stringify({ contextUsage: { usedTokens: tokens } }), now)
    },
    ends: (minutes = 0) => t3((db) => db.prepare("UPDATE orchestration_v2_projection_runs SET status = 'completed', requested_at = CASE WHEN ? > 0 THEN ? ELSE requested_at END, completed_at = ? WHERE thread_id = ? AND status = 'running'").run(minutes, ago(minutes + 1), ago(minutes), thread)),
    messages: () => t3((db) => db.prepare("SELECT payload_json FROM orchestration_v2_projection_messages WHERE thread_id = ? AND role = 'user' ORDER BY created_at, rowid").all(thread)).map((row) => JSON.parse(row.payload_json)),
    byVeinStack: () => own.messages().filter((message) => message.createdBy === "agent" && message.text.startsWith("[VeinStack]")).map((message) => message.text),
  }
  own.did(["init", "--name", name, "--prefix", prefix]); own.did(["coordinate"])
  return own
}
const has = (text, ...parts) => { for (const part of parts) assert(text.includes(part), `it says ${part}`, text) }
const byMcp = async (chat, calls) => {
  const server = spawn(exe, ["mcp"], { cwd: chat.app, env: { ...env, T3CODE_THREAD_ID: chat.thread } })
  let out = ""
  server.stdout.on("data", (bytes) => { out += bytes })
  server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: -1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "check", version: "1" } } })}\n${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`)
  calls.forEach((params, id) => server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "run", arguments: params } })}\n`))
  await until("the answers by MCP", () => out.split("\n").filter((line) => line.includes('"result"')).length > calls.length, 15_000)
  server.stdin.end()
  return out.trim().split("\n").map((line) => JSON.parse(line)).sort((a, b) => a.id - b.id).slice(1).map((said) => said.result.content.map((own) => own.text).join("\n"))
}
/** The end of every answer to a coordinator. */
const INBOX = /^Questions: only with question ask; (none waits|1 waits|\d+ wait) in the inbox$/
const inbox = (said, waits, what) => { const lines = said.trimEnd().split("\n"); assert(INBOX.test(lines.at(-1)) && lines.at(-1).includes(`; ${waits} in the inbox`) && lines.filter((line) => INBOX.test(line)).length === 1, what, said) }
/** Longer than the server takes to look, so that what it did not do by then it does not do. */
const aWhile = () => sleep(4500)
const HANDOVER = "The wall waits for its agent.\n\nI asked nothing."
const clean = ["coordinate", "clean", "--checked", "--handover", HANDOVER]

const longChat = async (chat) => {
  const { did, told, by, prefix } = chat, wall = `${prefix}-001`
  did(["task", "add", "--title", "Paint the wall", "--goal", "It is blue", "--acceptance", "It is blue"])
  chat.turn(149_000)
  same(told(["status"]), "Questions: only with question ask; none waits in the inbox\n", "a chat that is not long hears only where its questions go")
  did(["note", "add", "--kind", "limit", "--text", "Never publish", "--why", "it is not reviewed", "--said", "no publiques nada"])
  did(["delegate", wall, "--to", "harbour:gull-5", "--why", "clear"])
  by("chat:painter", ["brief", `${wall}-A1`])
  t3((db) => chat.holds(186_000, db))
  has(told(["status"]), "CONTEXT 186k tokens of 150k", "VeinStack starts this chat clean by itself when this turn ends, also with agents at work", "Write no handover")
  assert(JSON.parse(did(["status", "--json"])), "what reads the output of a command still can")
  same(by("chat:painter", ["status"]).stderr, "", "an agent hears nothing of the chat that coordinates")
  const [one, several, elsewhere] = await byMcp(chat, [{ commands: [["status"]] }, { commands: [["status"], ["note", "list"], ["nope"]] }, { commands: [["status"], ["note", "list"]], folder: chat.app }])
  for (const said of [one, several, elsewhere]) same(said.split("CONTEXT 186k").length, 2, "by MCP it is said once in each call")
  for (const said of [one, several, elsewhere]) inbox(said, "none waits", "and each call ends with where its questions go")

  assert(JSON.parse((await byMcp(chat, [{ commands: [["status", "--json"]] }]))[0].split("\nCONTEXT")[0]), "by MCP too")

  has(did(["coordinate", "clean"]), "--language <the one the person writes in>")
  chat.refused(clean, "missing --language")
  did(["question", "ask", "--title", "Which blue?", "--option", "Sky", "--option", "Sea", "--recommend", "1"])
  has(told(["status"]), `once the person answers ${prefix}-Q1`)
  inbox(told(["status"]), "1 waits", "it counts those that wait")
  chat.refused([...clean, "--language", "Spanish"], `you asked ${prefix}-Q1`)
  did(["question", "withdraw", `${prefix}-Q1`, "--reason", "any will do"])
  const before = chat.context()
  has(did([...clean, "--language", "Spanish"]), "When your turn ends VeinStack starts this same chat clean", "end your turn now")
  has(told(["status"]), "CONTEXT: this chat starts clean when your turn ends")
  await aWhile()
  same(chat.context(), before, "not while its turn goes on")

  t3((db) => db.prepare("UPDATE orchestration_v2_projection_provider_threads SET payload_json = json_set(payload_json, '$.pendingBackgroundTasks', json('[{\"command\":\"node wait.mjs\"}]')) WHERE provider_thread_id = ?").run(before))
  chat.ends()
  await aWhile()
  same(chat.context(), before, "nor while something it started still runs")
  t3((db) => {
    db.prepare("INSERT INTO orchestration_v2_projection_runtime_requests VALUES (?, ?, 'q', 'pending', ?, NULL)").run(`ask-${chat.name}`, chat.thread, ago(0))
    db.prepare("UPDATE orchestration_v2_projection_provider_threads SET payload_json = json_remove(payload_json, '$.pendingBackgroundTasks') WHERE provider_thread_id = ?").run(before)
  })
  await aWhile()
  same(chat.context(), before, "nor with a question of the chat open")
  did(["task", "add", "--title", "Written while it waited", "--goal", "g", "--acceptance", "a"])
  t3((db) => db.prepare("UPDATE orchestration_v2_projection_runtime_requests SET resolved_at = ? WHERE thread_id = ?").run(ago(0), chat.thread))
  await until("it starts clean", () => chat.context() !== before, 10_000)

  const all = chat.messages(), first = all.at(-1).text
  if (keep) { mkdirSync(keep, { recursive: true }); writeFileSync(join(keep, `first-${chat.name}.txt`), first) }
  assert(all.length >= 2 && all[0].text === "sigue", "the chat keeps all it had", all)
  assert(Buffer.byteLength(first) <= 16_384, "the first message fits in 16 KB", `${Buffer.byteLength(first)} bytes`)
  has(first, "write to them only in Spanish", `You coordinate ${chat.name} (${prefix})`, "The wall waits for its agent.", "Never publish", `${wall}-A1 implementation`, "Written while it waited")
  t3((db) => chat.holds(21_000, db))
  assert(!told(["status"]).includes("CONTEXT"), "a clean chat is not told it is long")
  did(["coordinate", "--since", first.match(/--since (\d+)/)[1]])
  chat.ends()

  writeFileSync(join(chat.app, "tide.txt"), "blue\n"); chat.git("commit", "-qam", "blue")
  by("chat:painter", ["attempt", "report", `${wall}-A1`, "--kind", "result", "--check", "1=seen"], "RESULT: SUCCEEDED\n")
  chat.turn(24_000, "agent", "the painter ended")
  has(did(["task", "deliver", wall, "--pass", "all"]), wall)
  did(["task", "accept", wall])
  chat.ends()
  await aWhile()
  same(chat.byVeinStack().length, 1, "it is emptied once")
}

const stories = {
  async "a long chat starts clean in its place, with an agent at work, whoever its provider is"() {
    await Promise.all([longChat(chatOf("tide", "TD", true)), longChat(chatOf("reef", "RF", false))])
  },
  async "when the person writes first they are answered first, and it starts clean after that"() {
    const chat = chatOf("quay", "QY", true)
    chat.turn(200_000)
    chat.did(["coordinate", "clean"]); await sleep(20)
    chat.did([...clean, "--no-rules", "--language", "Spanish"])
    await sleep(20)
    chat.turn(201_000, "user", "espera")
    await until("it says why it did not", () => chat.told(["status"]).includes("The last time it did not start clean: the person wrote first"), 10_000)
    same(chat.context(), "old-quay", "its context is the one it had")
    writeFileSync(join(dir, "closed-quay"), "")
    chat.ends()
    await aWhile()
    same(chat.context(), "old-quay", "with T3 Code closed it waits")
    rmSync(join(dir, "closed-quay"))
    await until("it starts clean by itself", () => chat.context() !== "old-quay", 45_000)
    has(chat.byVeinStack()[0], "The wall waits for its agent.", "Answer with one line only")
  },
  async "a long chat starts clean without a word from it, and what the board had for it goes in the same message"() {
    const chat = chatOf("pier", "PR", true), calm = chatOf("buoy", "BY", false)
    const says = (who, text) => { const run = t3((db) => db.prepare("SELECT run_id FROM orchestration_v2_projection_runs WHERE thread_id = ? AND status = 'running'").get(who.thread).run_id); t3((db) => db.prepare("INSERT INTO orchestration_v2_projection_messages VALUES (?, ?, ?, 'assistant', ?, '', ?)").run(`a-${run}`, who.thread, run, new Date().toISOString(), JSON.stringify({ text }))) }
    for (const own of [chat, calm]) {
      own.turn(160_000)
      own.did(["task", "add", "--title", "How the pier looks", "--goal", "g", "--acceptance", "a", "--kind", "design"])
      own.did(["note", "add", "--kind", "open", "--text", "Remind them to buy rope"])
      says(own, "Cuando seque la pintura te aviso con [la foto](t3-thread://v2/a/b).")
    }
    chat.did(["question", "ask", "--title", "Which rope?", "--option", "Hemp", "--option", "Nylon", "--recommend", "1"])
    chat.ends(); calm.ends()
    await until("one with nothing to wait for starts clean", () => calm.context() !== "old-buoy", 10_000)
    const alone = calm.byVeinStack()[0]
    if (keep) { mkdirSync(keep, { recursive: true }); writeFileSync(join(keep, "first-alone.txt"), alone) }
    has(alone, "Answer with one line only", "Remind them to buy rope", "Cuando seque la pintura te aviso con [la foto].", "nobody noted it before this chat started clean", "BY-001  How the pier looks", "There was no handover")
    assert(!alone.includes("WHAT VEINSTACK HAD FOR YOU"), "nothing had arrived", alone)
    await aWhile()
    same(chat.context(), "old-pier", "one that asked the person waits for them")
    const page = await (await fetch(`http://localhost:${port}/`)).text()
    const question = (await (await fetch(`http://localhost:${port}/api/questions?state=waiting`)).json()).questions.find((own) => own.title === "Which rope?").id
    const sent = await fetch(`http://localhost:${port}/api/answers`, { method: "POST", headers: { origin: `http://localhost:${port}`, "content-type": "application/json", "x-vstack-board-token": /"token":"([^"]+)"/.exec(page)[1] }, body: JSON.stringify({ answers: [{ question, option: "o1" }] }) })
    assert(sent.ok, "the board takes the answer", await sent.text())
    await until("it starts clean once they answer", () => chat.context() !== "old-pier", 10_000)
    await aWhile()
    const all = chat.byVeinStack()
    same(all.length, 1, "with one message and one turn")
    has(all[0].split("WHAT VEINSTACK HAD FOR YOU")[1], "Which rope?", "Hemp")
    has(all[0], "see to it now", "Remind them to buy rope")
    if (keep) writeFileSync(join(keep, "first-with-answer.txt"), all[0])
  },
  async "what it asks only in the chat is said once, counted on the board and never lost by starting clean"() {
    const chat = chatOf("mole", "ML", true), memory = async () => (await (await fetch(`http://127.0.0.1:${port}/api/memory?project=ML`)).json()).coordinator
    const ends = (text) => { const run = t3((db) => db.prepare("SELECT run_id FROM orchestration_v2_projection_runs WHERE thread_id = 'chat:mole' AND status = 'running'").get().run_id); t3((db) => db.prepare("INSERT INTO orchestration_v2_projection_messages VALUES (?, 'chat:mole', ?, 'assistant', ?, '', ?)").run(`a-${run}`, run, new Date().toISOString(), JSON.stringify({ text }))); chat.ends() }
    chat.turn(170_000); ends("## Why blue?\nIt is cheaper.\n\n**¿Pinto ya el muelle?** Yo esperaría.")
    chat.turn(171_000, "agent", "the painter ended")
    const first = chat.told(["status"])
    has(first, "NOT IN THE INBOX: you asked the person “¿Pinto ya el muelle?” only in the chat", "put it there now with vstack question ask", "once the person answers “¿Pinto ya el muelle?”")
    inbox(first, "none waits", "and the line of the inbox is still the last")
    assert(!chat.told(["status"]).includes("NOT IN THE INBOX"), "it is said once")
    const open = await memory()
    same([open.asked_in_chat, open.last_asked.words, open.last_asked.open], [1, "¿Pinto ya el muelle?", true], "the board counts it")
    chat.did(["coordinate", "clean"]); await sleep(20)
    chat.refused([...clean, "--no-rules", "--language", "Spanish"], "you asked “¿Pinto ya el muelle?”")
    chat.did(["question", "ask", "--title", "Paint the quay now?", "--option", "Yes", "--option", "Later", "--recommend", "2"])
    same((await memory()).asked_in_chat, 0, "once in the inbox it no longer counts")
    ends("ML-Q1 te espera en la bandeja. ¿Lo ves?")
    chat.turn(172_000); ends("Hecho. ¿Y la puerta?")
    await sleep(20); chat.turn(173_000, "user", "de azul")
    has(chat.told(["status"]), "“¿Y la puerta?” only in the chat. They answered there, but it never was in their inbox")
    same([(await memory()).asked_in_chat, (await memory()).last_asked.open], [1, false], "one the person answered there still counts")
  },
  async "a chat nobody writes to is asked to start clean, and then does"() {
    const chat = chatOf("isle", "IS", false), small = chatOf("cove", "CV", true)
    chat.turn(120_000); chat.ends(51); small.turn(40_000); small.ends(51)
    await until("it is asked", () => chat.byVeinStack().length === 1, 40_000)
    has(chat.byVeinStack()[0], "Nobody has written here for 50 minutes", "120k tokens", "vstack coordinate clean")
    same(small.byVeinStack(), [], "a short one is left alone")
    chat.did(["coordinate", "clean"]); chat.did([...clean, "--no-rules", "--language", "French"]); chat.ends()
    await until("it starts clean", () => chat.context() !== "old-isle", 10_000)
    has(chat.byVeinStack()[1], "write to them only in French")
  },
}

let failed = 0
const port = await freePort()
try {
  chatOf("first", "FT", true)
  execFileSync(exe, ["serve", "--background", "--port", String(port)], { cwd: dir, env, stdio: "ignore" })
  // Each has its own project, and most of what they do is wait.
  await Promise.all(Object.entries(stories).map(async ([name, run]) => {
    try { await run(); console.log(`ok   ${name}`) } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${error.stack}`) }
  }))
  const log = join(home, "serve.log")
  if (failed && existsSync(log)) console.log(readFileSync(log, "utf8"))
} finally {
  spawnSync(exe, ["serve", "stop"], { cwd: dir, env })
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
process.exit(failed ? 1 : 0)
