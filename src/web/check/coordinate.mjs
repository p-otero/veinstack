// node src/web/check/coordinate.mjs VSTACK_EXE : what a coordinator and its agents do with the real program, by command and by MCP, in an
// invented project, with an invented T3 Code and a home of their own. It says who may do what, when a change is reviewed, what each agent
// is told and that nobody is asked to do more than the person set. The last lines are what each of them has to read, in bytes.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { deflateSync } from "node:zlib"
import { start, stopAll } from "../../board/fixtures/servers.mjs"
import { freePort } from "./harbour.mjs"
import { assert, same } from "./person.mjs"

const exe = resolve(process.argv[2])
const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-co-"))), app = join(dir, "tide"), home = join(dir, "home")
const put = (name, text) => { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), text) }
const effort = (...values) => ({ optionDescriptors: [{ id: "effort", options: values.map((id) => ({ id })), currentValue: values[0] }] })
const soon = new Date(Date.now() + 3600_000).toISOString()
const provider = (instanceId, used, models) => ({ instanceId, displayName: instanceId, enabled: true, installed: true, models, usageLimits: { windows: [{ id: "session", kind: "session", label: "Session", usedPercent: used, resetsAt: soon }, { id: "weekly", kind: "weekly", label: "Weekly", usedPercent: 40, resetsAt: soon }] } })
put("t3/caches/harbour.json", JSON.stringify(provider("harbour", 40, [{ slug: "gull-5", name: "Gull 5", capabilities: effort("low", "high") }, { slug: "crab-2", name: "Crab 2" }, { slug: "old-1", name: "Old 1" }])))
put("t3/caches/lagoon.json", JSON.stringify(provider("lagoon", 100, [{ slug: "eel-3", name: "Eel 3" }])))
put("t3/caches/reef.json", JSON.stringify(provider("reef", 0, Array.from({ length: 60 }, (_, i) => ({ slug: `fish-${i}`, name: `Fish ${i}` })))))
put("t3/userdata/settings.json", JSON.stringify({ providerModelPreferences: { harbour: { hiddenModels: ["old-1"] } } }))
put("home/config.yaml", "serve:\n  autoStart: false\n")
put("tide/tide.txt", "low\n")
const env = { ...process.env, VSTACK_HOME: home, NF_HOME: join(dir, "nf"), LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: join(dir, "t3/userdata/statev2.sqlite"), VSTACK_T3_CLI: join(dir, "no-t3.exe"), NF_T3_STATE: join(dir, "none"), VSTACK_PI_SESSIONS: join(dir, "pi"), NF_PI_SESSIONS: join(dir, "pi"), VSTACK_OFFLINE: "1" }
const git = (...args) => execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", "-c", "core.autocrlf=false", ...args], { cwd: app, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-qm", "low tide")

// What the person writes in Ideas is in nothing that a chat reads, whatever it runs.
const IDEA = "A lighthouse nobody has asked for"
const unread = (text) => { assert(!text.includes(IDEA) && !text.includes("lighthouse-tag"), "no chat reads an idea", text); return text }
const chat = (thread, args, input = "") => { const ran = spawnSync(exe, args, { cwd: app, encoding: "utf8", input, env: { ...env, T3CODE_THREAD_ID: thread } }); unread(ran.stdout + ran.stderr); return ran }
const did = (thread, args, input) => { const ran = chat(thread, args, input); assert(ran.status === 0, `vstack ${args.join(" ")}`, ran.stderr); return ran.stdout }
const refused = (thread, args, why) => { const ran = chat(thread, args); assert(ran.status !== 0 && ran.stderr.includes(why), `vstack ${args.join(" ")} says ${why}`, ran.stderr + ran.stdout) }
const has = (text, ...parts) => { for (const part of parts) assert(text.includes(part), `it says ${part}`, text) }
const lacks = (text, ...parts) => { for (const part of parts) assert(!text.includes(part), `it does not say ${part}`, text) }
const call = (text) => JSON.parse(text.slice(text.indexOf("\n{") + 1))
/** What is on the branch of the moment goes into main, with nobody saying it to vstack. */
const merged = () => git("branch", "-f", "main", "HEAD")
const commit = (text) => { writeFileSync(join(app, "tide.txt"), `${text}\n`); git("commit", "-qam", text); return git("rev-parse", "HEAD") }
const MAIN = "chat:main", NEXT = "chat:next", read = {}
// What the invented T3 Code keeps of its chats, from when a story needs it.
const t3 = (use) => { const db = new DatabaseSync(env.VSTACK_T3_STATE); try { return use(db) } finally { db.close() } }
const wrote = (thread, text, createdBy = "user") => t3((db) => db.prepare("INSERT INTO orchestration_v2_projection_messages VALUES (?, ?, 'r', 'user', ?, ?, ?)").run(`m${Math.random()}`, thread, new Date().toISOString(), "", JSON.stringify({ createdBy, text })))
const answered = (thread, run, text) => t3((db) => db.prepare("INSERT INTO orchestration_v2_projection_messages VALUES (?, ?, ?, 'assistant', ?, ?, ?)").run(`m${process.hrtime.bigint()}`, thread, run, new Date().toISOString(), "", JSON.stringify({ text })))
const pause = () => new Promise((done) => setTimeout(done, 15))

// The one line that every agent gets, by which a chat of T3 Code is known as one of them, and the chats it opens and ends.
let line = ""
const now = () => new Date().toISOString()
const sent = (name, title, model, tree = null) => {
  const thread = `thread:delegated-task:${name}`
  t3((db) => {
    db.prepare("INSERT INTO orchestration_v2_projection_threads VALUES (?, ?, 'x', NULL, NULL, ?)").run(thread, title, JSON.stringify({ modelSelection: { instanceId: "harbour", model }, worktreePath: tree }))
    db.prepare("INSERT INTO orchestration_v2_projection_subagents VALUES (?, ?, ?, ?, ?)").run(`s:${name}`, MAIN, thread, now(), JSON.stringify({ prompt: line, title, model }))
    db.prepare("INSERT INTO orchestration_v2_projection_runs VALUES (?, ?, 1, 'running', ?, NULL, '{}')").run(`run:${name}`, thread, now())
  })
  return thread
}
const ended = (name, text) => t3((db) => {
  db.prepare("INSERT INTO orchestration_v2_projection_messages VALUES (?, ?, ?, 'assistant', ?, ?, ?)").run(`last:${name}`, `thread:delegated-task:${name}`, `run:${name}`, now(), now(), JSON.stringify({ text }))
  db.prepare("UPDATE orchestration_v2_projection_runs SET status = 'completed', completed_at = ? WHERE run_id = ?").run(now(), `run:${name}`)
})

const chunk = (kind, data) => {
  let crc = ~0
  for (const byte of Buffer.concat([Buffer.from(kind), data])) { crc ^= byte; for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1 }
  const size = Buffer.alloc(4), sum = Buffer.alloc(4)
  size.writeUInt32BE(data.length); sum.writeUInt32BE(~crc >>> 0)
  return Buffer.concat([size, Buffer.from(kind), data, sum])
}
/** A plain picture of 64 by 64, of its own grey. */
const picture = (grey) => {
  const head = Buffer.alloc(13)
  head.writeUInt32BE(64, 0); head.writeUInt32BE(64, 4); head[8] = 8
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.alloc(64 * 65, Buffer.concat([Buffer.from([0]), Buffer.alloc(64, grey)])))), chunk("IEND", Buffer.alloc(0))])
}

// A chat that has the MCP server of VeinStack.
const byMcp = (thread) => {
  const server = spawn(exe, ["mcp"], { cwd: app, env: { ...env, T3CODE_THREAD_ID: thread } })
  let left = "", id = 0
  const waiting = new Map(), broken = []
  server.stdout.on("data", (bytes) => {
    left += bytes
    for (let end; (end = left.indexOf("\n")) >= 0; left = left.slice(end + 1)) {
      try { const said = JSON.parse(left.slice(0, end)); waiting.get(said.id)?.(said) } catch { broken.push(left.slice(0, end)) }
    }
  })
  const ask = (method, params) => new Promise((done, failed) => {
    const own = ++id, late = setTimeout(() => failed(Error(`no answer to ${method}`)), 15_000)
    waiting.set(own, (said) => { clearTimeout(late); done(said.result) })
    server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: own, method, params })}\n`)
  })
  const use = async (commands, more = {}) => { const said = await ask("tools/call", { name: "run", arguments: { commands, ...more } }); return { bad: said.isError === true, text: unread(said.content[0].text) } }
  return { server, ask, use, broken }
}

const stories = {
  "a project starts without a policy"() {
    did(MAIN, ["init", "--name", "tide", "--prefix", "TD"])
    const text = did(MAIN, ["coordinate"])
    has(text, "COORD rev=", "proto=v2", "You coordinate tide (TD)", "Policy: none", "Ask the person only what is theirs", "never answer, repeat or mention them", "Every question for the person goes to the board's inbox", "put it whole in the chat too", "every picture needed to answer", "Never paste every picture: at most three", "the link to its review", "at most three of them", "--picture", "only when the person asks for one (as it comes)", "Nothing is open.")
    read.coordinator = text.length
    const rev = text.match(/COORD rev=(\d+)/)[1]
    const noop = did(MAIN, ["coordinate", "--since", rev])
    has(noop, `COORD rev=${rev}`, "unchanged — no changes")
    read.sinceNoop = noop.length
    has(did(MAIN, ["policy", "show"]), "No policy")
    assert(!existsSync(join(home, "policy.yaml")), "looking at the policy makes none")
    same(JSON.parse(did(MAIN, ["coordinate", "--json"])).thread, MAIN, "the chat that runs it coordinates")
    has(did("chat:other", ["coordinate", "recovery"]), "vstack attempt reconcile")
    refused(MAIN, ["coordinate", "weather"], "unknown topic 'weather'")
  },
  "the person writes an idea for it"() {
    const db = new DatabaseSync(join(home, "veinstack.db"))
    try {
      db.exec(`INSERT INTO ideas (id, machine_id, project_id, text, created_at, updated_at) SELECT 'i1', machine_id, id, '${IDEA}', '${now()}', '${now()}' FROM projects WHERE prefix = 'TD'`)
      db.exec("INSERT INTO idea_tags VALUES ('i1', 'lighthouse-tag')")
      same(db.prepare("SELECT count(*) AS many FROM ideas WHERE project_id IS NOT NULL").get().many, 1, "it is of the project that is coordinated")
    } finally { db.close() }
  },
  "the models are the ones that are on in T3 Code"() {
    const text = did(MAIN, ["models"])
    read.models = text.length
    has(text, "harbour  (session 40 % used", "gull-5", "crab-2", "--effort (option effort) low*|high", "eel-3  NOT NOW: the session quota is spent", "fish-9", "and 50 more: 'vstack models reef'")
    lacks(text, "old-1", "fish-10")
    has(did(MAIN, ["models", "--all"]), "fish-59")
    has(did(MAIN, ["models", "reef"]), "fish-59")
    lacks(did(MAIN, ["models", "gull"]), "crab-2", "reef")
    has(did(MAIN, ["models", "whale"]), "no model that is on")
    did(MAIN, ["quota", "keep", "harbour", "70"])
    has(did(MAIN, ["models", "harbour"]), "the person keeps 70 %", "gull-5  NOT NOW")
    did(MAIN, ["quota", "keep", "harbour", "0"])
    refused(MAIN, ["quota", "keep", "harbour", "101"], "a percentage from 0 to 100")
  },
  "a task goes to another agent with one line"() {
    did(MAIN, ["task", "add", "--title", "High tide", "--goal", "The file says high", "--acceptance", "It says high", "--acceptance", "Nothing else changes", "--said", "quiero que suba la marea", "--work-kind", "quick", "--size", "small", "--why", "one word"])
    refused(MAIN, ["delegate", "TD-001", "--to", "harbour:old-1", "--why", "x"], "is not on in T3 Code")
    refused(MAIN, ["delegate", "TD-001", "--to", "lagoon:eel-3", "--why", "x"], "cannot be used now")
    refused(MAIN, ["delegate", "TD-001", "--to", "harbour:gull-5", "--effort", "huge", "--why", "x"], "is one of low|high")
    refused(MAIN, ["delegate", "TD-001", "--to", "harbour:gull-5"], "missing --why")
    const said = did(MAIN, ["delegate", "TD-001", "--to", "harbour:gull-5", "--effort", "high", "--why", "small and clear"])
    has(said, "TD-001-A1 waits for its agent", "If you did not call delegate_task in this same turn")
    const asked = call(said)
    same([asked.role, asked.target, asked.isolation], ["implementation", { providerInstanceId: "harbour", model: "gull-5", options: { effort: "high" } }, "shared"], "the call of T3 Code")
    assert(asked.task.length < 300 && asked.title === "High tide" && asked.task.includes('{"commands":[["brief"]]}'), "the agent gets one line", asked)
    line = asked.task
    has(did(MAIN, ["coordinate"]), line)
    same(JSON.parse(did(MAIN, ["attempt", "show", "TD-001-A1", "--json"])).coordinator_thread_id, MAIN, "who hands it out is who coordinates")
    did(MAIN, ["task", "add", "--title", "Low tide", "--goal", "g", "--acceptance", "a"])
    same(call(did(MAIN, ["delegate", "TD-002", "--to", "harbour:crab-2", "--why", "x"])).isolation, "worktree", "two that write at once have a checkout each")
    did(MAIN, ["attempt", "finish", "TD-002-A1", "--status", "cancelled"])
    did(MAIN, ["task", "set", "TD-002", "--status", "cancelled"])
  },
  "its brief has everything, and taking it records its chat"() {
    lacks(did(MAIN, ["attempt", "show", "TD-001-A1"]), "thread:")
    did(MAIN, ["brief", "TD-001-A1"])
    lacks(did(MAIN, ["attempt", "show", "TD-001-A1"]), "thread:")
    const text = did("chat:gull", ["brief", "TD-001-A1"])
    read.worker = text.length
    has(text, "quiero que suba la marea", "1. It says high", "2. Nothing else changes", "vstack attempt report TD-001-A1 --kind result")
    lacks(text, "It was done and it is not right yet", "screen", "--migrations")
    has(did(MAIN, ["attempt", "show", "TD-001-A1"]), "TD-001-A1  active", "thread: chat:gull")
    did("chat:nosy", ["brief", "TD-001-A1"])
    has(did(MAIN, ["attempt", "show", "TD-001-A1"]), "thread: chat:gull")
  },
  "what it reports waits for the coordinator"() {
    git("checkout", "-qb", "high"); commit("high")
    refused("chat:gull", ["attempt", "report", "TD-001-A1", "--kind", "result", "--verdict", "accept"], "--verdict is of a review")
    refused("chat:gull", ["attempt", "report", "TD-001-A1", "--kind", "result", "--done"], "--done ends research or a design")
    did("chat:gull", ["attempt", "report", "TD-001-A1", "--kind", "result", "--check", "1=cmd: cat tide.txt", "--check", "2=one line changed"], "RESULT: SUCCEEDED\nIt says high.\n")
    has(did(MAIN, ["attempt", "show", "TD-001-A1"]), "TD-001-A1  active")
  },
  "without asking for a review there is none"() {
    const text = did(MAIN, ["task", "deliver", "TD-001", "--pass", "all"])
    has(text, "skip  reviewed only when the person asks", "next: vstack task accept TD-001")
  },
  "a review is by another model, and its changes stop the task"() {
    refused(MAIN, ["delegate", "TD-001", "--kind", "review", "--to", "harbour:gull-5", "--why", "x"], "another model reviews it")
    same(call(did(MAIN, ["delegate", "TD-001", "--kind", "review", "--to", "harbour:crab-2", "--why", "the person asked"])).role, "review", "the role of a review")
    const text = did("chat:crab", ["brief", "TD-001-A2"])
    read.reviewer = text.length
    has(text, "Change nothing", "git diff ", "who wrote it says: 1 cmd: cat tide.txt; 2 one line changed", "--verdict accept|changes")
    did("chat:crab", ["attempt", "report", "TD-001-A2", "--kind", "result", "--verdict", "changes"], "BLOCKER tide.txt:1 it has to say HIGH\n")
    has(did(MAIN, ["attempt", "show", "TD-001-A2"]), "TD-001-A2  succeeded", "verdict: changes", `reviewed head: ${git("rev-parse", "HEAD")}`)
    refused(MAIN, ["task", "accept", "TD-001"], "vstack delegate TD-001 --repair-of TD-001-A1")
  },
  "a repair goes on in the chat of who did it"() {
    const said = did(MAIN, ["delegate", "TD-001", "--repair-of", "TD-001-A1"])
    has(said, "Now call t3_thread_send")
    same(call(said).threadId, "chat:gull", "the same chat")
    const repairBrief = did("chat:gull", ["brief", "TD-001-A3"])
    read.repair = repairBrief.length
    has(repairBrief, "REVIEW_NOTES:", "it has to say HIGH", "(branch high)")
    has(did("chat:gull", ["brief", "TD-001-A3", "--full"]), "It was done and it is not right yet", "it has to say HIGH", "(branch high)")
    commit("HIGH")
    did("chat:gull", ["attempt", "report", "TD-001-A3", "--kind", "result", "--check", "1=cmd: cat tide.txt", "--check", "2=one line"], "RESULT: SUCCEEDED\n")
    did(MAIN, ["task", "deliver", "TD-001", "--pass", "all"])
    has(did(MAIN, ["task", "accept", "TD-001"]), "TD-001  review", "approved, not DONE yet", "on high is not in main")
    has(did(MAIN, ["coordinate"]), "Approved, to merge", "TD-001")
    merged()
    lacks(did(MAIN, ["coordinate"]), "Approved, to merge")
    has(did(MAIN, ["task", "show", "TD-001"]), "TD-001  done")
    has(did(MAIN, ["models", "gull"]), "0 of 1 right the first time")
  },
  "the project says when a change is reviewed, and a task says otherwise"() {
    did(MAIN, ["review", "when", "whole", "--every-project"])
    has(did(MAIN, ["review", "when"]), "whole", "set for every project")
    did(MAIN, ["review", "when", "task"])
    has(did(MAIN, ["coordinate"]), "Reviews: one when each task ends (set for this project)")
    refused(MAIN, ["review", "when", "never"], "asked|task|whole|needed")
    const add = (title, ...more) => did(MAIN, ["task", "add", "--title", title, "--goal", "g", "--acceptance", "a", ...more])
    const write = (key, text) => {
      did(MAIN, ["delegate", key, "--to", "harbour:gull-5", "--why", "x"])
      did(`chat:${key}`, ["brief", `${key}-A1`]); commit(text)
      did(`chat:${key}`, ["attempt", "report", `${key}-A1`, "--kind", "result", "--check", "1=seen"], "RESULT: SUCCEEDED\n")
      return did(MAIN, ["task", "deliver", key, "--pass", "all"])
    }
    add("Reviewed")
    has(write("TD-003", "three"), "next: vstack delegate TD-003 --kind review --to <provider:model>")
    refused(MAIN, ["task", "accept", "TD-003"], "review")
    did(MAIN, ["delegate", "TD-003", "--kind", "review", "--to", "harbour:crab-2", "--why", "x"])
    did("chat:r", ["brief", "TD-003-A2"])
    did("chat:r", ["attempt", "report", "TD-003-A2", "--kind", "result", "--verdict", "accept"], "1 PASS\n")
    merged(); did(MAIN, ["task", "accept", "TD-003"])
    add("Not reviewed", "--reviews", "asked")
    has(write("TD-004", "four"), "next: vstack task accept TD-004")
    merged(); did(MAIN, ["task", "accept", "TD-004"])
    did(MAIN, ["review", "when", "clear"])
    has(did(MAIN, ["review", "when"]), "whole", "set for every project")
    did(MAIN, ["review", "when", "clear", "--every-project"])
    has(did(MAIN, ["review", "when"]), "as it comes")
  },
  "what it commits in the shared checkout is its own, also on the main branch"() {
    git("checkout", "-q", "main"); git("merge", "-q", "--ff-only", "high")
    did(MAIN, ["task", "add", "--title", "On main", "--goal", "g", "--acceptance", "a"])
    did(MAIN, ["delegate", "TD-005", "--to", "harbour:gull-5", "--why", "x"])
    did("chat:main-writer", ["brief", "TD-005-A1"])
    const head = commit("on main")
    const ran = chat("chat:main-writer", ["attempt", "report", "TD-005-A1", "--kind", "result", "--check", "1=seen"], "RESULT: SUCCEEDED\n")
    same([ran.status, ran.stderr], [0, ""], "nothing to add by hand")
    same(JSON.parse(did(MAIN, ["attempt", "show", "TD-005-A1", "--json"])).commits, [head], "its commit")
    did(MAIN, ["task", "deliver", "TD-005", "--pass", "all"])
    did(MAIN, ["task", "reject", "TD-005", "--comment", "it says it twice"])
    did(MAIN, ["delegate", "TD-005", "--repair-of", "TD-005-A1"])
    has(did("chat:main-writer", ["brief", "TD-005-A2"]), "it says it twice")
    const again = commit("on main, once")
    const repaired = chat("chat:main-writer", ["attempt", "report", "TD-005-A2", "--kind", "result", "--check", "1=seen"], "RESULT: SUCCEEDED\n")
    same([repaired.status, repaired.stderr], [0, ""], "nor in its repair")
    same(JSON.parse(did(MAIN, ["attempt", "show", "TD-005-A2", "--json"])).commits, [again], "the commit of its repair")
    did(MAIN, ["task", "deliver", "TD-005", "--pass", "all"]); did(MAIN, ["task", "accept", "TD-005"])
  },
  "a whole is reviewed once, with all its parts"() {
    did(MAIN, ["task", "add", "--title", "Whole", "--goal", "g", "--acceptance", "all of it", "--reviews", "whole", "--work-kind", "big"])
    for (const part of ["first", "second"]) did(MAIN, ["task", "add", "--title", part, "--goal", "g", "--acceptance", "a", "--parent", "TD-006"])
    for (const key of ["TD-007", "TD-008"]) {
      did(MAIN, ["delegate", key, "--to", "harbour:gull-5", "--why", "x"])
      has(did(`chat:${key}`, ["brief", `${key}-A1`]), "It is part of TD-006, Whole")
      commit(key)
      did(`chat:${key}`, ["attempt", "report", `${key}-A1`, "--kind", "result", "--check", "1=seen"], "RESULT: SUCCEEDED\n")
      has(did(MAIN, ["task", "deliver", key, "--pass", "all"]), `next: vstack task accept ${key}`)
      did(MAIN, ["task", "accept", key])
    }
    refused(MAIN, ["delegate", "TD-006", "--kind", "review", "--to", "harbour:gull-5", "--why", "x"], "another model reviews it")
    did(MAIN, ["delegate", "TD-006", "--kind", "review", "--to", "harbour:crab-2", "--why", "x"])
    has(did("chat:w", ["brief", "TD-006-A1"]), "TD-007-A1, first: git diff", "TD-008-A1, second: git diff")
  },
  "one that finds something out ends by itself"() {
    did(MAIN, ["task", "add", "--title", "Why", "--goal", "know why", "--acceptance", "the cause", "--work-kind", "bug"])
    did(MAIN, ["delegate", "TD-009", "--kind", "research", "--to", "harbour:gull-5", "--why", "x"])
    has(did("chat:why", ["brief", "TD-009-A1"]), "Change no product code", "--done")
    did("chat:why", ["attempt", "report", "TD-009-A1", "--kind", "result", "--done"], "RESULT: SUCCEEDED\nThe moon.\n")
    has(did(MAIN, ["attempt", "show", "TD-009-A1", "--reports"]), "TD-009-A1  succeeded", "The moon.")
  },
  async "an agent does the same by MCP"() {
    const { server, ask, use, broken } = byMcp(MAIN)
    try {
      const met = await ask("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "check", version: "1" } })
      server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`)
      const { tools } = await ask("tools/list", {})
      same(tools.map((tool) => [tool.name, tool._meta]), [["run", { "anthropic/alwaysLoad": true }]], "one tool, that nobody has to look for")
      has(met.instructions, "ask the person through question ask", "rules in coordinate")
      has((await use([["question", "ask", "--title", "Red or blue?", "--option", "Red", "--option", "Blue"]])).text, "asked TD-Q1", "Put it whole in the chat now, this once", "show it in that same message", "--picture")
      has((await use([["question", "answered", "TD-Q1", "--text", "Red"]])).text, "answered in chat")
      writeFileSync(join(app, "kira.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"))
      const asked = (await use([["question", "ask", "--title", "Is this Kira?", "--picture", "kira.png :: Kira [front]"]])).text
      const shown = asked.match(/!\[Kira \(front\)\]\(<?([^>)]+)>?\)/)
      assert(shown && existsSync(shown[1]) && !shown[1].includes("\\") && shown[1].includes("/questions/"), "the answer shows the copy of the picture", asked)
      const port = await freePort()
      await start(exe, ["serve", "--port", String(port)], { cwd: app, env })
      try {
        const get = (path) => fetch(`http://127.0.0.1:${port}${path}`)
        const [picture] = (await (await get("/api/board")).json()).inbox.questions.find((one) => one.title === "Is this Kira?").pictures
        same([picture.name, picture.kind], ["Kira [front]", "image"], "the inbox has it")
        const file = await get(picture.src)
        same([file.status, file.headers.get("content-type"), Buffer.from(await file.arrayBuffer()).equals(readFileSync(join(app, "kira.png")))], [200, "image/png", true], "the board gives its file")
      } finally { await stopAll() }
      await use([["question", "answered", "TD-Q2", "--text", "Yes"]])
      has(did(MAIN, ["clean", "--older-than", "0", "--yes"]), "TD-Q2 closed")
      assert(!existsSync(shown[1]) && existsSync(join(app, "kira.png")), "clean takes the copy once the question is closed")
      read.tools = JSON.stringify(tools).length + met.instructions.length
      const first = (await use([["coordinate"], ["models"]])).text
      has(first, "[1] COORD rev=", "You coordinate tide (TD)", "[2] harbour")
      read.start = first.length
      const startRev = first.match(/COORD rev=(\d+)/)[1]
      const deltaNoop = (await use([["coordinate", "--since", startRev]])).text
      has(deltaNoop, "unchanged — no changes")
      has((await use([["coordinate", "integration"]])).text, "--kind integration")
      const odd = `It's "$HOME" \\ año\nand more "inputSchema":`
      await use([["task", "add", "--title", "By MCP", "--goal", odd, "--acceptance", "a"]])
      same(JSON.parse((await use([["task", "show", "TD-010", "--json"]])).text).goal, odd, "no shell touches the words")
      await use([["delegate", "TD-010", "--kind", "research", "--to", "harbour:gull-5", "--why", "x"]])
      has((await use([["brief", "TD-010-A1"]])).text, "Change no product code")
      same((await use([["attempt", "report", "TD-010-A1", "--kind", "result", "--done"]], { input: "RESULT: SUCCEEDED\nmañana\n" })).bad, false, "the input reaches the command")
      has((await use([["attempt", "show", "TD-010-A1", "--reports"]])).text, "mañana")
      const both = await use([["task", "show", "TD-010"], ["note", "list"]])
      assert(!both.bad && both.text.startsWith("[1] TD-010") && both.text.includes("\n[2] "), "several in one call", both)
      const cut = await use([["task", "show", "TD-010"], ["nope"], ["task", "add", "--title", "Never", "--goal", "g", "--acceptance", "a"]])
      assert(cut.bad && cut.text.includes("the 1 after it did not run"), "they stop at the first that fails", cut)
      assert(!did(MAIN, ["task", "list"]).includes("Never"), "and the rest never ran")
      assert((await use(["task", "show", "TD-010"])).text.startsWith("TD-010"), "one command without its list")
      for (const wrong of [[], [[]], ["task", ["list"]], [[1]], "task", [{ a: 1 }]]) assert((await use(wrong)).bad, "what is no command is an error", wrong)
      for (const topic of ["direct", "setup", "policy"]) assert(!(await use([["guide", topic]])).bad, `it explains ${topic}`)
      for (const words of [["app"], ["serve"], ["mcp"], ["run", "--", "node"], ["setup"]]) {
        const said = await use([words])
        assert(said.bad && said.text.includes("needs a terminal"), `${words[0]} is for a terminal`, said)
      }
      assert((await use([["nope"]])).bad, "a command that is none is an error")
      same(broken, [], "only messages go out")
    } finally {
      server.stdin.end()
      same(await new Promise((done) => server.on("exit", done)), 0, "it ends when its client goes")
    }
  },
  "what matters is noted, and a limit is said and lifted by the person"() {
    t3((db) => db.exec(`CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, title TEXT, created_at TEXT, archived_at TEXT, deleted_at TEXT, payload_json TEXT);
      CREATE TABLE orchestration_v2_projection_messages (message_id TEXT, thread_id TEXT, run_id TEXT, role TEXT, created_at TEXT, updated_at TEXT, payload_json TEXT);
      INSERT INTO orchestration_v2_projection_threads VALUES ('chat:main', 'Tide talk', 'x', NULL, NULL, '{"modelSelection":{"model":"gull-5"}}'), ('chat:next', 'Second talk', 'x', NULL, NULL, NULL)`))
    has(did(MAIN, ["coordinate"]), "Memory: this chat may start clean", "Starting clean: by itself past 150k tokens; vstack coordinate clean, when a whole work ends")
    refused(MAIN, ["note", "add", "--kind", "limit", "--text", "Never publish"], "a limit needs --why")
    has(did(MAIN, ["note", "add", "--kind", "limit", "--text", "Never publish", "--why", "it is not reviewed", "--said", "no publiques nada"]), "N1 is on the notes of TD", "Tell the person now, in one line")
    lacks(did(MAIN, ["note", "add", "--kind", "goal", "--text", "A tide people can read"]), "Tell the person")
    refused(MAIN, ["note", "add", "--kind", "decision", "--text", "Publish it", "--replaces", "N1"], "Tell them which one it is and why")
    refused(MAIN, ["note", "forget", "N1", "--reason", "it is in the way"], "is a limit of the person")
    refused(MAIN, ["note", "add", "--kind", "wish", "--text", "x"], "goal|limit|decision|discarded|open")
    refused(MAIN, ["note", "add", "--kind", "decision", "--text", "x".repeat(8300)], "Nothing was saved")
    has(did(MAIN, ["coordinate"]), "Your notes (0.1 of 8 KB):", "N1 limit: Never publish  Why: it is not reviewed  They said: “no publiques nada”", "N2 goal: A tide people can read")
  },
  "a topic keeps its own sheet, and who builds it reads it"() {
    did(MAIN, ["task", "add", "--title", "Shape of the harbour", "--goal", "g", "--acceptance", "a", "--kind", "design"])
    did(MAIN, ["note", "add", "--task", "TD-011", "--kind", "decision", "--text", "One quay", "--why", "ships are small", "--said", "un muelle vale"])
    did(MAIN, ["note", "add", "--task", "TD-011", "--kind", "discarded", "--text", "Two quays", "--why", "twice the work"])
    did(MAIN, ["note", "add", "--task", "TD-011", "--kind", "open", "--text", "Its colour"])
    has(did(MAIN, ["note", "list"]), "TD-011 Shape of the harbour: not started, 3 notes, 1 still open")
    has(did(MAIN, ["note", "list", "--task", "TD-011"]), "decision: One quay  Why: ships are small", "discarded: Two quays", "Talked about in “Tide talk” (gull-5), thread chat:main")
    has(did(MAIN, ["task", "show", "TD-011"]), "sheet:", "One quay")
    did(MAIN, ["task", "add", "--title", "Build it", "--goal", "g", "--acceptance", "a", "--depends-on", "TD-011"])
    did(MAIN, ["note", "add", "--task", "TD-011", "--kind", "decision", "--text", "It is blue", "--replaces", "N5"])
    has(did(MAIN, ["note", "list", "--task", "TD-011", "--all"]), "no longer: N5 Its colour (now N6)")
    did(MAIN, ["delegate", "TD-012", "--to", "harbour:gull-5", "--why", "x", "--override"])
    const text = did("chat:builder", ["brief", "TD-012-A1"])
    has(text, "Limit of the person: Never publish, because it is not reviewed", "OMITTED_REFS (read only if needed):", "TD-011 Shape of the harbour", "vstack note list --task TD-011")
    lacks(text, "Decided: One quay", "Its colour")
  },
  "a part reads its parent sheet, keeps deps as OMITTED_REFS, and names unlinked topics"() {
    did(MAIN, ["task", "add", "--title", "Harbour", "--goal", "g", "--acceptance", "a", "--depends-on", "TD-011"])
    did(MAIN, ["note", "add", "--task", "TD-013", "--kind", "decision", "--text", "Stone pier", "--why", "holds waves"])
    did(MAIN, ["task", "add", "--title", "Its wall", "--goal", "g", "--acceptance", "a", "--parent", "TD-013"])
    did(MAIN, ["task", "add", "--title", "Lights", "--goal", "g", "--acceptance", "a", "--kind", "design"])
    did(MAIN, ["note", "add", "--task", "TD-015", "--kind", "decision", "--text", "Only at night"])
    has(did(MAIN, ["delegate", "TD-014", "--to", "harbour:gull-5", "--why", "x", "--override"]), "With it go the sheets of TD-013, not those of TD-015 Lights", "vstack task depend TD-014 --on <KEY>")
    const text = did("chat:wall", ["brief", "TD-014-A1"])
    has(text, "Decided: Stone pier, because holds waves", "OMITTED_REFS (read only if needed):", "TD-011 Shape of the harbour", "Also talked over, for other tasks: TD-015 Lights")
    lacks(text, "Decided: One quay", "Only at night")
    did(MAIN, ["attempt", "finish", "TD-014-A1", "--status", "cancelled"])
    for (const key of ["TD-014", "TD-013", "TD-015"]) did(MAIN, ["task", "set", key, "--status", "cancelled"])
  },
  "one command adds a task and hands it out, or leaves nothing"() {
    const add = (title, ...more) => ["task", "add", "--title", title, "--goal", "g", "--acceptance", "a", ...more]
    refused(MAIN, add("Never", "--to", "harbour:old-1", "--to-why", "x"), "is not on in T3 Code")
    refused(MAIN, add("Never", "--to", "harbour:gull-5"), "missing --to-why")
    lacks(did(MAIN, ["task", "list"]), "Never")
    for (const [key, role, ...more] of [["TD-016", "implementation"], ["TD-017", "research", "--work-kind", "bug"], ["TD-018", "design", "--kind", "design"]]) {
      const asked = call(did(MAIN, add(`One go ${key}`, ...more, "--to", "harbour:gull-5", "--effort", "high", "--to-why", "the person named it")))
      same([asked.role, asked.title, asked.target.options], [role, `One go ${key}`, { effort: "high" }], "what it is handed out for")
      did(MAIN, ["attempt", "finish", `${key}-A1`, "--status", "cancelled"])
      did(MAIN, ["task", "set", key, "--status", "cancelled"])
    }
  },
  async "it starts clean only when nothing would be lost"() {
    refused(MAIN, ["coordinate", "clean", "--checked"], "run 'vstack coordinate clean' first")
    wrote(MAIN, "lo del muelle me gusta"); wrote(MAIN, "TD-012 is back", "agent")
    const text = did(MAIN, ["coordinate", "clean"])
    has(text, "lo del muelle me gusta", "TD-006", "Nothing noted of these")
    lacks(text, "TD-012 is back")
    refused(MAIN, ["coordinate", "clean", "--checked"], "what was talked about TD-009, TD-010 is not on its sheet")
    has(did(MAIN, ["note", "list", "--task", "TD-009"]), "No notes.")
    did(MAIN, ["note", "add", "--task", "TD-009", "--kind", "decision", "--text", "The moon does it"])
    did(MAIN, ["note", "add", "--task", "TD-010", "--kind", "decision", "--text", "Tomorrow"])
    await pause(); wrote(MAIN, "[Assistant quote](t3-citation://v1/x?text=one+quay&comment=y+azul)")
    refused(MAIN, ["coordinate", "clean", "--checked"], "wrote after you looked")
    await pause()
    const before = did(MAIN, ["coordinate", "clean"])
    has(before, "Being done, with its assignment on the board", "TD-012  Build it", "Then the handover", "in 2048 bytes at most")
    lacks(before, "There are no notes of the whole project", "Your last handover")
    refused(MAIN, ["coordinate", "clean", "--checked"], "missing --handover")
    refused(MAIN, ["coordinate", "clean", "--checked", "--handover", "x".repeat(2049), "--language", "Spanish"], "2048 is the most")
    answered(MAIN, "t1", "Let me look"); answered(MAIN, "t1", "The quay is done. Shall I paint it?"); answered(MAIN, "t2", "TD-012 is read")
    const clean = (left, ...more) => call(did(MAIN, ["coordinate", "clean", "--checked", "--handover", left, ...more]))
    refused(MAIN, ["coordinate", "clean", "--checked", "--handover", "x"], "missing --language")
    const asked = clean("The tide waits for TD-012.\n\nI asked if the quay is painted.", "--language", "Spanish")
    same(asked, { threadId: MAIN, message: asked.message, mode: "queue", freshContext: true }, "the call that cleans its own chat")
    await pause(); wrote(MAIN, "píntalo ya")
    const back = did(MAIN, ["coordinate"])
    read.cleaned = back.length
    has(back, "word for word", "lo del muelle me gusta", "(on “one quay”) y azul", "TD-011 Shape of the harbour", "Never publish")
    has(back, "Handover, left by the chat", "  The tide waits for TD-012.\n  I asked if the quay is painted.\n", "How the last turns of the chat ended", "The quay is done. Shall I paint it?", "TD-012 is read")
    has(back, "píntalo ya", "TD-012-A1 implementation: ", "  Build it")
    lacks(back, "TD-012 is back", "Let me look", "No notes of the whole project")
    assert(Buffer.byteLength(back) <= 16384, "all it reads fits in 16 KB", `${Buffer.byteLength(back)} bytes`)
    has(did(MAIN, ["coordinate", "clean"]), "Your last handover, of ", "The tide waits for TD-012.", "píntalo ya")
    clean("Nothing waits.")
    const again = did(MAIN, ["coordinate"])
    has(again, "Nothing waits."); lacks(again, "The tide waits for")
    refused("chat:builder", ["coordinate", "clean"], "does not coordinate")
  },
  "another chat takes over only when the person says so"() {
    const asked = did(NEXT, ["coordinate"])
    has(asked, "“Tide talk” (gull-5) already coordinates tide (TD)", "Being done for it now: TD-006-A1, TD-012-A1", "Ask the person")
    lacks(asked, "You coordinate")
    did(MAIN, ["note", "list"]); did(MAIN, ["note", "add", "--kind", "open", "--text", "Who cleans the quay"])
    has(did(NEXT, ["coordinate", "--take-over"]), "You coordinate tide (TD)", "You took over from “Tide talk” (gull-5)", "Still answering there: TD-006-A1, TD-012-A1", "Never publish", "lo del muelle me gusta")
    for (const words of [["task", "deliver", "TD-012"], ["task", "accept", "TD-012"], ["delegate", "TD-012", "--to", "harbour:gull-5", "--why", "x"]]) refused(MAIN, words, "“Second talk” coordinates TD now")
    refused(MAIN, ["task", "accept", "TD-012"], '{"threadId":"chat:next"')
    refused(MAIN, ["note", "add", "--kind", "open", "--text", "x"], "not this chat")
    has(did("chat:builder", ["brief", "TD-012-A1"]), "TD-011 Shape of the harbour")
    has(did(MAIN, ["coordinate"]), "“Second talk” already coordinates")
    t3((db) => db.exec("UPDATE orchestration_v2_projection_threads SET archived_at = 'x' WHERE thread_id = 'chat:next'"))
    has(did(MAIN, ["coordinate"]), "You coordinate tide (TD)", "You took over from “Second talk”")
  },
  "the end of a whole work offers to start clean"() {
    for (const own of ["TD-006-A1", "TD-012-A1"]) did(MAIN, ["attempt", "finish", own, "--status", "cancelled"])
    did(MAIN, ["task", "add", "--title", "Last", "--goal", "g", "--acceptance", "a"])
    did(MAIN, ["delegate", "TD-019", "--to", "harbour:gull-5", "--why", "x"])
    did("chat:last", ["brief", "TD-019-A1"]); commit("last")
    did("chat:last", ["attempt", "report", "TD-019-A1", "--kind", "result", "--check", "1=seen"], "RESULT: SUCCEEDED\n")
    did(MAIN, ["task", "deliver", "TD-019", "--pass", "all"])
    has(did(MAIN, ["task", "accept", "TD-019"]), "vstack coordinate clean")
  },
  "one command delivers and closes, and says what it frees"() {
    did(MAIN, ["task", "add", "--title", "First", "--goal", "g", "--acceptance", "a"])
    did(MAIN, ["task", "add", "--title", "Second", "--goal", "g", "--acceptance", "a", "--depends-on", "TD-020", "--reviews", "task"])
    const written = (key) => {
      did(MAIN, ["delegate", key, "--to", "harbour:gull-5", "--why", "x"])
      did(`chat:${key}`, ["brief", `${key}-A1`]); commit(key)
      did(`chat:${key}`, ["attempt", "report", `${key}-A1`, "--kind", "result", "--check", "1=seen"], "RESULT: SUCCEEDED\n")
      return did(MAIN, ["task", "deliver", key, "--pass", "all", "--accept"])
    }
    has(written("TD-020"), "TD-020  done", "now it can start: TD-021 Second")
    const waits = written("TD-021")
    has(waits, "TD-021  review", "next: vstack delegate TD-021 --kind review")
    assert(!waits.includes("TD-021  done"), "a review that is due is not skipped", waits)
  },
  async "over MCP an agent works in its own checkout, and a chat does a task by itself"() {
    const other = join(dir, "beside"), there = (...args) => execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", ...args], { cwd: other, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
    did(MAIN, ["task", "add", "--title", "Here", "--goal", "g", "--acceptance", "a", "--to", "harbour:gull-5", "--to-why", "x"])
    did(MAIN, ["task", "add", "--title", "Beside", "--goal", "g", "--acceptance", "a", "--to", "harbour:gull-5", "--to-why", "x"])
    git("worktree", "add", "-q", "-b", "beside", other)
    t3((db) => db.exec(`INSERT INTO orchestration_v2_projection_threads VALUES ('chat:alone', 'Alone', 'x', NULL, NULL, '{"modelSelection":{"instanceId":"harbour","model":"gull-5"}}')`))
    const worker = byMcp("chat:beside"), own = byMcp("chat:alone")
    try {
      for (const chat of [worker, own]) await chat.ask("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "check", version: "1" } })
      has((await worker.use([["brief", "TD-023-A1"]])).text, "the run tool of the vstack MCP server", "with this as its input:")
      writeFileSync(join(other, "tide.txt"), "beside\n"); there("commit", "-qam", "beside")
      const told = await worker.use([["attempt", "report", "TD-023-A1", "--kind", "result", "--check", "1=seen"]], { input: "RESULT: SUCCEEDED\n", folder: other })
      assert(!told.bad && !told.text.includes("note:"), "it reports from another checkout", told.text)
      same(JSON.parse(did(MAIN, ["attempt", "show", "TD-023-A1", "--json"])).commits, [there("rev-parse", "HEAD")], "with the commit of that checkout")
      const none = await worker.use([["status"]], { folder: join(dir, "nowhere") })
      assert(none.bad && none.text.includes("there is no folder"), "a folder that is none", none.text)
      has((await own.use([["guide", "direct"]])).text, "vstack task add --here")
      const add = ["task", "add", "--title", "Alone", "--goal", "g", "--acceptance", "a", "--here"]
      assert((await own.use([[...add, "--to", "harbour:gull-5"]])).bad, "this chat or another, not both")
      const made = await own.use([add])
      assert(!made.bad, "it starts it and says how", made.text)
      has(made.text, "TD-024-A1: you do this yourself.", "vstack attempt report TD-024-A1", "vstack task deliver TD-024 --pass all --accept")
      has(did(MAIN, ["attempt", "show", "TD-024-A1"]), "TD-024-A1  active", "thread: chat:alone", "harbour", "gull-5")
      const done = commit("alone")
      const closed = await own.use([["attempt", "report", "TD-024-A1", "--kind", "result", "--check", "1=seen"], ["task", "deliver", "TD-024", "--pass", "all", "--accept"]], { input: "RESULT: SUCCEEDED\n" })
      assert(!closed.bad && closed.text.includes("TD-024  done"), "it reports and closes in one call", closed.text)
      same(JSON.parse(did(MAIN, ["attempt", "show", "TD-024-A1", "--json"])).commits, [done], "with its commit")
    } finally {
      await Promise.all([worker, own].map(({ server }) => new Promise((done) => { server.on("exit", done); server.stdin.end() })))
      git("worktree", "remove", "--force", other)
    }
  },
  async "what is handed out in one turn finds its attempt, and its report goes to the board"() {
    t3((db) => db.exec(`CREATE TABLE orchestration_v2_projection_runs (run_id TEXT, thread_id TEXT, ordinal INTEGER, status TEXT, requested_at TEXT, completed_at TEXT, payload_json TEXT);
      CREATE TABLE orchestration_v2_projection_subagents (subagent_id TEXT, thread_id TEXT, child_thread_id TEXT, started_at TEXT, payload_json TEXT)`))
    did(MAIN, ["delegate", "TD-022", "--kind", "research", "--to", "harbour:gull-5", "--why", "x"])
    for (const old of ["TD-022-A1", "TD-022-A2", "TD-023-A1"]) did(MAIN, ["attempt", "finish", old, "--status", "cancelled"])
    const attempt = (key) => JSON.parse(did(MAIN, ["attempt", "show", key, "--json"]))

    const quay = sent("quay", "Paint the quay", "gull-5")
    const waits = chat(quay, ["brief"])
    assert(waits.status !== 0 && waits.stderr.includes("nothing is recorded for this chat"), "without its record it does nothing", waits)
    const late = byMcp(quay)
    await late.ask("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "check", version: "1" } })
    const asked = late.use([["brief"]])
    did(MAIN, ["task", "add", "--title", "Paint the quay", "--goal", "It is blue", "--acceptance", "blue", "--acceptance", "dry", "--no-ui", "--to", "harbour:gull-5", "--to-why", "x"])
    const text = (await asked).text
    await new Promise((done) => { late.server.on("exit", done); late.server.stdin.end() })
    has(text, "TD-025-A1: you do this yourself.", "RESULT: READY | CHOICE | DROP | BLOCKED - ", "\n  SHOW: ", "\n  GAPS: ", "vstack attempt report TD-025-A1 --kind result, with this form as its input:")
    has(text, "900 characters at most, or it is refused", "It answers one line: your whole last message")
    has(text, "What is theirs and nothing here settles you never pick or leave to the report: ask before doing it", "What is technical you decide")
    lacks(text, "--check", "MIGRATIONS")
    read.worker = text.length
    has(did(MAIN, ["attempt", "show", "TD-025-A1"]), "TD-025-A1  active", `thread: ${quay}`)
    const head = commit("blue")
    has(did(MAIN, ["task", "show", "TD-025"]), "TD-025-A1")
    same(attempt("TD-025-A1").reports, [], "while it works nothing is taken")
    const seen = join(dir, "quay.png")
    writeFileSync(seen, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"))
    const story = "The whole story of the paint. ".repeat(200)
    const report = (dry) => `RESULT: READY - The quay is blue, keep it\nSHOW: ${seen} :: The quay from the sea\nGAPS: Not seen at night\n1: it is blue | cat tide.txt\n2: ${dry}\n\n${story}`
    const painter = byMcp(quay)
    await painter.ask("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "check", version: "1" } })
    const reports = (dry) => painter.use([["attempt", "report", "TD-025-A1", "--kind", "result"]], { input: report(dry) })
    const long = await reports("it is dry ".repeat(90))
    assert(long.bad && long.text.includes("900 is the most") && attempt("TD-025-A1").reports.length === 0, "a summary that is too long is refused, and nothing is recorded", long.text)
    const kept = await reports("it is dry")
    await new Promise((done) => { painter.server.on("exit", done); painter.server.stdin.end() })
    const last = kept.text.split("and nothing else:\n")[1]?.split("\n")[0].trim()
    same([kept.bad, last], [false, "RESULT: READY - The quay is blue, keep it"], "it is told the line to end with")
    ended("quay", last)
    const shown = did(MAIN, ["task", "deliver", "TD-025"])
    has(shown, "RESULT: READY - The quay is blue, keep it", "GAPS: Not seen at night", "PICTURES: 1 on the board", "(proposed: it is blue | cat tide.txt)", "(proposed: it is dry)")
    lacks(shown, "The whole story")
    same(readFileSync(shown.match(/its whole report: (.+)/)[1].trim(), "utf8"), `${report("it is dry").trim()}\n`, "the whole report is in the file it names")
    same(attempt("TD-025-A1").last_message_chars, last.length, "how long its last message was comes from T3")
    lacks(did(MAIN, ["models"]), "last messages over")
    const closed = did(MAIN, ["task", "deliver", "TD-025", "--pass", "all", "--accept"])
    has(closed, "TD-025  done", "1: it is blue | cat tide.txt")
    same([attempt("TD-025-A1").commits, attempt("TD-025-A1").reports.length], [[head], 1], "its commit and its report, once")
    has(did(MAIN, ["attempt", "show", "TD-025-A1", "--attachments"]), "The quay from the sea")

    did(MAIN, ["task", "add", "--title", "Paint it", "--goal", "g", "--acceptance", "a", "--to", "harbour:gull-5", "--to-why", "x"])
    const other = join(dir, "aside")
    has(did(MAIN, ["task", "add", "--title", "Paint it", "--goal", "h", "--acceptance", "a", "--to", "harbour:crab-2", "--to-why", "x"]), "so its isolation is worktree", '"isolation":"worktree"')
    git("worktree", "add", "-q", "-b", "aside", other)
    const crab = sent("crab", "Paint it", "crab-2", other), gull = sent("gull", "Paint it", "gull-5")
    has(did(crab, ["brief"]), "TD-027-A1"); has(did(gull, ["brief"]), "TD-026-A1")
    writeFileSync(join(other, "tide.txt"), "aside\n")
    execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", "-c", "core.autocrlf=false", "commit", "-qam", "aside"], { cwd: other })
    ended("crab", `Done.\n\n**RESULT: SUCCEEDED**\n- 1: seen\n\n${story}`); ended("gull", "I could not find the paint.")
    const both = did(MAIN, ["attempt", "reconcile"])
    has(both, "TD-026-A1", "TD-027-A1")
    same([attempt("TD-027-A1").branch, attempt("TD-027-A1").checks.length, attempt("TD-026-A1").reports], ["aside", 1, []], "each from its own checkout, and what is no report is left alone")
    has(did(MAIN, ["attempt", "show", "TD-027-A1"]), "characters, over the 900 it may have")
    has(did(MAIN, ["models", "crab"]), "1 of 1 last messages over 900 characters")
    did(MAIN, ["attempt", "finish", "TD-026-A1", "--status", "cancelled"])
    did(MAIN, ["task", "deliver", "TD-027", "--pass", "all"])

    did(MAIN, ["delegate", "TD-027", "--kind", "review", "--to", "harbour:gull-5", "--why", "x"])
    const judge = sent("judge", "Paint it", "gull-5")
    const review = did(judge, ["brief"])
    has(review, "TD-027-A2: you review", "VERDICT: accept | changes")
    read.reviewer = review.length
    ended("judge", "VERDICT: changes\n1 FAIL\nBLOCKER tide.txt:1 it is not blue")
    refused(MAIN, ["task", "accept", "TD-027"], "--repair-of TD-027-A1")
    has(did(MAIN, ["attempt", "show", "TD-027-A2"]), "TD-027-A2  succeeded", "verdict: changes")
    const deltaAfter = did(MAIN, ["coordinate", "--since", "0"])
    has(deltaAfter, "proto=v2 unchanged")
    lacks(deltaAfter, "You coordinate tide")
    read.sinceDelta = deltaAfter.length
    git("worktree", "remove", "--force", other)
  },
  async "a finished design reaches Review by itself with all it shows, and the person approves it or sends it back"() {
    const shots = join(dir, "shots"), slashed = shots.replaceAll("\\", "/")
    mkdirSync(shots)
    writeFileSync(join(shots, "sheet.md"), "# The sheet\n")
    for (let i = 0; i < 60; i += 1) writeFileSync(join(shots, `s${i}.png`), picture(i * 4))
    const design = (name, ...more) => {
      const key = did(MAIN, ["task", "add", "--title", `Design ${name}`, "--goal", "g", "--acceptance", "it is clear", "--acceptance", "The person approves it", "--kind", "design", "--to", "harbour:gull-5", "--to-why", "x", ...more]).match(/TD-\d+/)[0]
      const agent = sent(name, `Design ${name}`, "gull-5")
      has(did(agent, ["brief"]), `${key}-A1`, "Change no product code", "each point you really checked")
      return { key, agent, name }
    }
    const ready = design("ready"), choice = design("choice"), blocked = design("blocked"), drop = design("drop", "--ui")
    const wall = did(MAIN, ["task", "add", "--title", "Build the design", "--goal", "g", "--acceptance", "a", "--depends-on", ready.key]).match(/TD-\d+/)[0]
    const shows = Array.from({ length: 60 }, (_, i) => `SHOW: ${slashed}/s${i}.png :: Screen ${i}`)
    ended("ready", `RESULT: READY - Build it so\n${shows.join("\n")}\nSHOW: ${slashed}/lost.png :: The lost one\nSHOW: ${slashed}/sheet.md :: The sheet\nGAPS: none\n1: it is clear | sheet.md`)
    ended("choice", `RESULT: CHOICE - Red or blue, I advise blue\nSHOW: ${slashed}/sheet.md :: The sheet\nGAPS: none`)
    ended("blocked", "RESULT: BLOCKED - Who is it for?\nGAPS: all")
    const port = await freePort()
    await start(exe, ["serve", "--port", String(port)], { cwd: app, env })
    try {
      const at = `http://localhost:${port}`, board = async () => (await (await fetch(`${at}/api/board`)).json()).tasks
      const token = /"token":"([^"]+)"/.exec(await (await fetch(at)).text())[1]
      const post = async (path, body) => { const answer = await fetch(`${at}${path}`, { method: "POST", headers: { origin: at, "x-vstack-board-token": token, "content-type": "application/json" }, body: JSON.stringify(body) }); const text = await answer.text(); assert(answer.status === 200, path, text); return JSON.parse(text) }
      // Only the board is read: a command of whoever coordinates would take the reports too.
      const until = async (key, status) => { for (const from = Date.now(); Date.now() - from < 45_000; await new Promise((done) => setTimeout(done, 250))) { const task = (await board()).find((one) => one.id === key); if (task.status === status) return task } throw Error(`${key} did not get to ${status}`) }
      await until(choice.key, "review")
      const seen = await until(ready.key, "review")
      same(seen.handover.unseen, ["The lost one"], "the review names the one that is missing")
      ended("drop", `RESULT: DROP - It is not worth it\nSHOW: ${slashed}/sheet.md :: The sheet\nGAPS: none\n${"why ".repeat(300)}`)
      await until(drop.key, "review")
      same((await board()).find((one) => one.id === blocked.key).status, "working", "one that is blocked stays where it is")
      has(did(MAIN, ["attempt", "show", `${blocked.key}-A1`]), "active")
      const state = (key) => JSON.parse(did(MAIN, ["task", "show", key, "--json"]))
      const files = JSON.parse(did(MAIN, ["attempt", "show", `${ready.key}-A1`, "--attachments", "--json"])).attachments
      same([files.length, new Set(files.map((one) => one.sha256)).size, files.every((one) => existsSync(one.path))], [61, 61, true], "its sixty pictures and its sheet, each of them")
      has(did(MAIN, ["coordinate"]), "Designs in Review, for the person:", `${ready.key}  Design ready`, "never ask in the chat if it is approved")
      const marked = (await board()).flatMap((one) => one.attempts).filter((one) => one.longMessage).map((one) => [one.id, one.longMessage.characters > 900, one.longMessage.model.model])
      assert(marked.some(([id, over]) => id === `${drop.key}-A1` && over) && !marked.some(([id]) => id === `${choice.key}-A1`), "the board marks the one that said too much", marked)
      refused(MAIN, ["task", "deliver", ready.key, "--pass", "all"], "it goes to review by itself")
      refused(MAIN, ["task", "accept", ready.key], "a person accepts it")

      const shown = (task) => ({ attempt: `${task.key}-A${task.last ?? 1}`, commit: null, updatedAt: state(task.key).updated_at })
      const image = files.find((one) => one.name === "Screen 7")
      const { notes } = await post(`/api/tasks/${ready.key}/notes`, { spot: { target: "media", place: image.id, name: "Screen 7", mark: { tool: "pin", x: 0.5, y: 0.5, x2: 0.5, y2: 0.5 } }, colour: "red", text: "too tight" })
      same((await post(`/api/tasks/${ready.key}/reject`, { shown: shown(ready), comment: "almost", notes: [{ id: notes[0].id, text: "too tight" }] })).status, "working", "sent back")
      did(MAIN, ["delegate", ready.key, "--repair-of", `${ready.key}-A1`])
      same(state(ready.key).status, "working", "while it is drawn again")
      const again = did(ready.agent, ["brief"])
      has(again, `${ready.key}-A2: repair`, "Change no product code.", "almost", "Screen 7", "too tight")
      const drawn = again.match(/drawn on (.+?\.png)/)
      assert(drawn && existsSync(drawn[1]) && !readFileSync(drawn[1]).equals(picture(28)), "with the picture that has the mark", again)
      const chatOf = ready.agent
      t3((db) => { db.prepare("INSERT INTO orchestration_v2_projection_runs VALUES ('run:ready-2', ?, 2, 'running', ?, NULL, '{}')").run(chatOf, now()); db.prepare("INSERT INTO orchestration_v2_projection_messages VALUES ('last:ready-2', ?, 'run:ready-2', 'assistant', ?, ?, ?)").run(chatOf, now(), now(), JSON.stringify({ text: `RESULT: READY - Wider now\nSHOW: ${slashed}/s7.png :: Screen 7\nGAPS: none` })); db.prepare("UPDATE orchestration_v2_projection_runs SET status = 'completed', completed_at = ? WHERE run_id = 'run:ready-2'").run(now()) })
      await until(ready.key, "review")
      ready.last = 2
      for (const task of [ready, choice, drop]) same((await post(`/api/tasks/${task.key}/accept`, { shown: shown(task) })).status, "done", `${task.name} is approved`)
      same(state(ready.key).acceptance.map((one) => [one.result, one.evidence]), [["pass", "approved by the user"], ["pass", "approved by the user"]], "and that settles what nobody checked")
      has(did(MAIN, ["task", "list", "--status", "todo"]), wall)
    } finally { await stopAll() }
    did(MAIN, ["attempt", "finish", `${blocked.key}-A1`, "--status", "cancelled"])
  },
  "branches are joined and checked apart, and one line wakes the chat that asked"() {
    return checked()
  },
  "a project of several repositories: one task in two of them, from the hand-out to its review"() {
    const yard = join(dir, "yard"), api = join(yard, "api"), web = join(yard, "tools", "web"), site = join(dir, "site")
    const run = (folder, ...args) => execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", "-c", "core.autocrlf=false", ...args], { cwd: folder, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
    const write = (folder, name) => { writeFileSync(join(folder, name), `${name}\n`); run(folder, "add", "-A"); run(folder, "commit", "-qm", name); return run(folder, "rev-parse", "HEAD") }
    put("yard/.gitignore", "/api/\n/tools/\n")
    for (const folder of [yard, api, web, site]) { mkdirSync(folder, { recursive: true }); run(folder, "init", "-q", "-b", "main"); write(folder, "start.txt") }
    const inside = (folder, thread, args) => spawnSync(exe, args, { cwd: folder, encoding: "utf8", input: "", env: { ...env, T3CODE_THREAD_ID: thread } })
    const ran = (folder, args, thread = MAIN) => { const made = inside(folder, thread, args); assert(made.status === 0, `vstack ${args.join(" ")}`, made.stderr); return made.stdout }
    const no = (folder, args, why) => { const made = inside(folder, MAIN, args); assert(made.status !== 0 && made.stderr.includes(why), `vstack ${args.join(" ")} says ${why}`, made.stderr + made.stdout) }
    const slashes = (path) => path.replaceAll("\\", "/"), same_path = (a, b, what) => same(slashes(a).toLowerCase(), slashes(b).toLowerCase(), what)
    const attempt = (key) => JSON.parse(ran(yard, ["attempt", "show", key, "--json"]))

    ran(yard, ["init", "--name", "yard", "--prefix", "YD"])
    no(site, ["status"], "is not registered")
    no(yard, ["project", "repo", "add", app], "already a repository of tide (TD)")
    has(ran(yard, ["project", "repo", "add", site]), "site", "is now a repository of yard")
    has(ran(yard, ["project", "repo", "add", api]), "it is inside the folder of the project")
    same(JSON.parse(ran(yard, ["project", "repo", "list", "--json"])).map((own) => `${own.name} ${own.place}`), ["yard main", "api inside", "web inside", "site outside"], "its repositories")
    no(yard, ["project", "repo", "remove", "api"], "only one added with")
    has(ran(yard, ["coordinate"]), "Its repositories, by name", "--repo <name>", "site  outside")
    lacks(did(MAIN, ["coordinate"]), "Its repositories, by name")

    // Another writes in api, so whoever comes next needs a copy of its own there.
    ran(yard, ["task", "add", "--title", "Alone", "--goal", "g", "--acceptance", "a", "--repo", "api"])
    same(call(ran(yard, ["delegate", "YD-001", "--to", "harbour:gull-5", "--why", "x"])).isolation, "shared", "T3 Code has no copy of api to make")
    same_path(attempt("YD-001-A1").worktree, api, "the first works in its main copy")

    no(yard, ["task", "add", "--title", "Pay", "--goal", "g", "--acceptance", "a", "--repo", "nothing"], "it has yard, api, web, site")
    const both = sent("both", "Pay", "gull-5")
    const asked = call(ran(yard, ["task", "add", "--title", "Pay", "--goal", "A person can pay", "--acceptance", "it pays", "--acceptance", "it has a button", "--no-ui", "--repo", "api", "--repo", "site", "--to", "harbour:gull-5", "--to-why", "x"]))
    same(asked.isolation, "shared", "nor of these two")
    const text = ran(yard, ["brief"], both)
    has(text, "YD-002-A1: you do this yourself.", "Work in each repository in its own folder", `site: ${slashes(site)}, from commit`, "This project has more repositories: yard", "web (")
    const own = text.match(/git -C "([^"]+)" worktree add -b (\S+) "([^"]+)" (\S+)/)
    assert(own, "it says how to make its copy of api", text)
    run(own[1], ...["worktree", "add", "-q", "-b", own[2], own[3], own[4]])
    run(site, "checkout", "-qb", "pay-page")
    const [apiBase, siteBase] = [run(api, "rev-parse", "HEAD"), run(site, "rev-parse", "HEAD")]
    const pay = write(own[3], "pay.txt"), page = write(site, "page.txt"), button = write(site, "button.txt")
    ended("both", `RESULT: READY - It pays, keep it\nGAPS: none\n1: it pays | ${own[3]}\n2: there it is | ${site}`)

    for (const folder of [api, web, site, own[3], join(yard, "tools")]) same(JSON.parse(ran(folder, ["status", "--json"])).project.prefix, "YD", `the project of ${folder}`)
    const known = attempt("YD-002-A1")
    same([known.branch, known.commits, known.reports.length], ["yd-002-a1", [pay], 1], "what it did in api")
    same_path(known.repository, api, "its first repository"); same_path(known.worktree, own[3], "its folder there")
    same([known.other_repositories.length, known.other_repositories[0].branch, known.other_repositories[0].commits], [1, "pay-page", [page, button]], "what it did in site")
    same_path(known.other_repositories[0].repository, site, "its second repository")

    ran(yard, ["task", "deliver", "YD-002", "--pass", "all"])
    ran(yard, ["delegate", "YD-002", "--kind", "review", "--to", "harbour:crab-2", "--why", "x"])
    const judge = sent("both-judge", "Pay", "crab-2")
    const review = ran(yard, ["brief"], judge)
    has(review, `in api: git -C "${slashes(api)}" diff ${apiBase.slice(0, 12)}..${pay.slice(0, 12)}`, `in site: git -C "${slashes(site)}" diff ${siteBase.slice(0, 12)}..${button.slice(0, 12)}`)
    ended("both-judge", "VERDICT: changes\n1 PASS\nBLOCKER button.txt:1 it has no colour")
    no(yard, ["task", "accept", "YD-002"], "--repair-of YD-002-A1")
    const judged = attempt("YD-002-A2")
    same([judged.verdict, judged.reviewed_head, judged.other_repositories[0].reviewed_head], ["changes", pay, button], "it read both")

    ran(yard, ["delegate", "YD-002", "--repair-of", "YD-002-A1"])
    const repair = attempt("YD-002-A3")
    same([repair.base_commit, repair.other_repositories[0].base_commit], [pay, button], "a repair starts in each where its work ended")
    has(ran(yard, ["brief", "YD-002-A3"], both), "api: ", "(branch yd-002-a1)", "site: ", "(branch pay-page)", "it has no colour")
    const colour = write(site, "colour.txt")
    t3((db) => db.prepare("INSERT INTO orchestration_v2_projection_runs VALUES ('run:both-2', ?, 2, 'running', ?, NULL, '{}')").run(both, now()))
    t3((db) => { db.prepare("INSERT INTO orchestration_v2_projection_messages VALUES ('last:both-2', ?, 'run:both-2', 'assistant', ?, ?, ?)").run(both, now(), now(), JSON.stringify({ text: "RESULT: READY - It has a colour\nGAPS: none\n1: it pays\n2: blue" })); db.prepare("UPDATE orchestration_v2_projection_runs SET status = 'completed', completed_at = ? WHERE run_id = 'run:both-2'").run(now()) })
    ran(yard, ["task", "deliver", "YD-002", "--pass", "all"])
    same([attempt("YD-002-A3").commits, attempt("YD-002-A3").other_repositories[0].commits], [[], [colour]], "what the repair did, only where it did it")

    no(yard, ["try", "YD-001", "--no-open"], "found no app to start in YD; describe its parts under 'try'")

    // One that moved: with nothing to know it by, its name says which it was.
    const moved = join(dir, "moved-site")
    run(site, "checkout", "-q", "main"); renameSync(site, moved)
    has(ran(yard, ["project", "repo", "list"]), "NOT THERE")
    has(ran(yard, ["project", "repo", "add", moved, "--name", "site"]), "site is now at", "3 attempts", "git worktree repair")
    same_path(attempt("YD-002-A1").other_repositories[0].repository, moved, "its work goes with it")
    has(ran(yard, ["project", "repo", "remove", "site"]), "is no longer of yard")
    run(moved, "remote", "add", "origin", "https://example.test/site.git")
    has(ran(yard, ["project", "repo", "add", moved]), "moved-site", "is now a repository of yard")
    const again = join(dir, "again")
    renameSync(moved, again)
    has(ran(yard, ["project", "repo", "add", again]), "is now at")
    same(JSON.parse(ran(yard, ["project", "repo", "list", "--json"])).filter((one) => one.place === "outside").map((one) => [one.name, one.missing]), [["moved-site", undefined]], "it is the same one")
  },
  async "a task that was only researched waits in review until the person accepts it"() {
    const added = did(MAIN, ["task", "add", "--title", "Which tide", "--goal", "Say which tide", "--acceptance", "it is said", "--work-kind", "lookup"])
    const key = added.match(/TD-\d+/)[0]
    did(MAIN, ["delegate", key, "--kind", "research", "--to", "harbour:gull-5", "--why", "x"])
    did(MAIN, ["attempt", "report", `${key}-A1`, "--kind", "result", "--check", "1=read"], "RESULT: READY - the high one\n")
    has(did(MAIN, ["task", "deliver", key, "--pass", "all", "--accept"]), `${key}  review`, "delivered, but not closed:", "brings a report for the person")
    has(did(MAIN, ["task", "accept", key, "--said", "read"]), `${key}  done`)
  },
}

// The checks of an invented project run by the real program, with an invented T3 Code that keeps what it is sent.
const checked = async () => {
  const quay = join(dir, "quay"), log = join(dir, "sent.txt"), config = (text) => put("home/projects/QY.yaml", text)
  const run = (...args) => execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", "-c", "core.autocrlf=false", ...args], { cwd: quay, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
  put("quay/lamp.txt", "off\n")
  put("quay/suite.mjs", `import { existsSync, readFileSync } from "node:fs"
const again = process.argv[2] === "again", has = existsSync, tests = [["lamp lights", !has("dark.txt")], ["bell rings", again || !has("slow.txt")], ["pier holds", has("pier.txt")]]
const run = again ? tests.slice(0, has("dark.txt") ? 1 : 2).filter(([name]) => name !== "bell rings" || has("slow.txt")) : tests, bad = run.filter(([, good]) => !good)
for (const [name] of bad) console.log(name + " (depth 1, Direct) native\\n  timeout cases=1: late")
console.log("listed=0 picked=" + run.length + " executed=" + run.length + " passed=" + (run.length - bad.length) + " failed=" + bad.length + " skipped=0 refused=0")
process.exit(bad.length ? 1 : 0)
`)
  run("init", "-q", "-b", "main"); run("add", "-A"); run("commit", "-qm", "quay")
  const branch = (name, file, text) => { run("checkout", "-qb", name, "main"); put(`quay/${file}`, text); run("add", "-A"); run("commit", "-qm", name); run("checkout", "-q", "main") }
  branch("feat/pier", "pier.txt", "a pier\n"); branch("feat/slow", "slow.txt", "slow\n"); branch("feat/dark", "dark.txt", "dark\n"); branch("feat/red", "lamp.txt", "red\n"); branch("feat/blue", "lamp.txt", "blue\n")
  put("t3.cmd", `@echo off\r\necho to %4>>"${log}"\r\nfindstr "^">>"${log}"\r\necho {"threadId":"x","messageId":"m1","delivery":"started"}\r\n`)
  const own = { ...env, VSTACK_T3_CLI: join(dir, "t3.cmd"), T3CODE_THREAD_ID: MAIN }
  const ask = (...args) => spawnSync(exe, args, { cwd: quay, encoding: "utf8", input: "", env: own })
  const ok = (...args) => { const made = ask(...args); assert(made.status === 0, `vstack ${args.join(" ")}`, made.stderr + made.stdout); return made.stdout }
  const told = () => existsSync(log) ? readFileSync(log, "utf8").replaceAll("\r", "") : ""
  const until = async (what, find) => { for (const end = Date.now() + 60_000; Date.now() < end; await new Promise((done) => setTimeout(done, 200))) { const found = find(); if (found) return found } assert(false, what, told() + ok("check", "status")) }
  const line = (number) => until(`C${number} is told`, () => told().split("\n").find((one) => one.startsWith(`C${number} `)))
  const suite = `"${process.execPath}" suite.mjs`

  ok("init", "--name", "quay", "--prefix", "QY")
  assert(ask("check", "feat/pier").stderr.includes("QY.yaml"), "without checks it says where to write them")
  lacks(ok("coordinate"), "vstack check <branch>")
  config(`check:\n  steps:\n    - command: '${suite}'\n      again: '${suite} again'\n    - copy: window\n      command: echo window\n`)
  has(ok("coordinate"), "vstack check <branch>")
  const refs = run("for-each-ref"), clash = ask("check", "feat/pier", "feat/red", "feat/blue")
  assert(clash.status === 1 && clash.stdout.includes("lamp.txt: feat/red and feat/blue"), "a clash is said by file and branches", clash.stdout + clash.stderr)
  assert(ask("check", "feat/none").stderr.includes("'feat/none' is not a branch"), "a branch that is not there")
  has(ok("check", "feat/pier"), "C1 main@", "one line comes to this chat")
  const good = await line(1)
  has(good, "+ feat/pier@", ": PASS in ", "2 of 2 steps, 3 tests. Logs: ")
  read.check = good.length
  has(told(), `to ${MAIN}\n`)
  ok("check", "feat/pier", "feat/slow", "feat/dark")
  has(await line(2), ": FAIL in ", "1 of 3 tests: lamp lights. Log: ")
  ok("check", "feat/pier", "feat/slow")
  has(await line(3), ": PASS in ", "Only the second time: bell rings.")
  same(run("for-each-ref"), refs, "no branch changed"); same(run("status", "--porcelain"), "", "the checkout is as it was")

  config(`check:\n  steps:\n    - command: ping -n 90 127.0.0.1\n`)
  ok("check", "feat/pier"); ok("check", "feat/slow")
  has(ok("check", "feat/pier"), "is already on its way")
  await until("C4 runs", () => ok("check", "status", "C4").includes("running for"))
  has(ok("coordinate"), "Check C4 main@", "Check C5 main@")
  ok("check", "stop", "C5"); ok("check", "status")
  await until("C5 stops before its turn", () => ok("check", "status", "C5").includes("STOPPED"))
  // The process of the check dies: the server is who tells.
  process.kill(JSON.parse(readFileSync(join(home, "checks/QY/4/runner.json"), "utf8")).who.pid)
  try { await start(exe, ["serve", "--port", String(await freePort())], { cwd: quay, env: own }); has(await line(4), "LOST") } finally { await stopAll() }
  same(told().split("\n").filter((one) => /^C\d/.test(one)).length, 4, "each one is told once, and the one that was stopped to nobody")
}

const BUDGETS = {
  tools: 1400,
  coordinator: 6400,
  worker: 2600,
  reviewer: 2600,
  repair: 2048,
  models: 1200,
  sinceNoop: 100,
  check: 400,
}

let failed = 0
for (const [name, run] of Object.entries(stories)) {
  try { await run(); console.log(`ok   ${name}`) } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${error.message}`); break }
}
if (!failed) {
  for (const [key, limit] of Object.entries(BUDGETS)) {
    const actual = read[key]
    if (actual === undefined || actual > limit) {
      console.log(`FAIL budget ${key}: ${actual} > ${limit} bytes`)
      failed += 1
    } else {
      console.log(`ok   budget ${key}: ${actual} <= ${limit} bytes`)
    }
  }
}
rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
console.log(`to read, in bytes: ${Object.entries(read).map(([who, bytes]) => `${who} ${bytes}`).join(", ")}`)
process.exit(failed ? 1 : 0)
