// node src/web/check/coordinate.mjs VSTACK_EXE : what a coordinator and its agents do with the real program, by command and by MCP, in an
// invented project, with an invented T3 Code and a home of their own. It says who may do what, when a change is reviewed, what each agent
// is told and that nobody is asked to do more than the person set. The last lines are what each of them has to read, in bytes.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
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
const env = { ...process.env, VSTACK_HOME: home, NF_HOME: join(dir, "nf"), LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: join(dir, "t3/userdata/statev2.sqlite"), NF_T3_STATE: join(dir, "none"), VSTACK_PI_SESSIONS: join(dir, "pi"), NF_PI_SESSIONS: join(dir, "pi"), VSTACK_OFFLINE: "1" }
const git = (...args) => execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", "-c", "core.autocrlf=false", ...args], { cwd: app, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim()
git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-qm", "low tide")

const chat = (thread, args, input = "") => spawnSync(exe, args, { cwd: app, encoding: "utf8", input, env: { ...env, T3CODE_THREAD_ID: thread } })
const did = (thread, args, input) => { const ran = chat(thread, args, input); assert(ran.status === 0, `vstack ${args.join(" ")}`, ran.stderr); return ran.stdout }
const refused = (thread, args, why) => { const ran = chat(thread, args); assert(ran.status !== 0 && ran.stderr.includes(why), `vstack ${args.join(" ")} says ${why}`, ran.stderr + ran.stdout) }
const has = (text, ...parts) => { for (const part of parts) assert(text.includes(part), `it says ${part}`, text) }
const lacks = (text, ...parts) => { for (const part of parts) assert(!text.includes(part), `it does not say ${part}`, text) }
const call = (text) => JSON.parse(text.slice(text.indexOf("\n{") + 1))
const commit = (text) => { writeFileSync(join(app, "tide.txt"), `${text}\n`); git("commit", "-qam", text); return git("rev-parse", "HEAD") }
const MAIN = "chat:main", read = {}

const stories = {
  "a project starts without a policy"() {
    did(MAIN, ["init", "--name", "tide", "--prefix", "TD"])
    const text = did(MAIN, ["coordinate"])
    has(text, "You coordinate tide (TD)", "Policy: none", "only when the person asks for one (as it comes)", "Nothing is open.")
    read.coordinator = text.length
    has(did(MAIN, ["policy", "show"]), "No policy")
    assert(!existsSync(join(home, "policy.yaml")), "looking at the policy makes none")
    same(JSON.parse(did(MAIN, ["coordinate", "--json"])).thread, MAIN, "the chat that runs it coordinates")
    has(did("chat:other", ["coordinate", "recovery"]), "vstack attempt reconcile")
    refused(MAIN, ["coordinate", "weather"], "unknown topic 'weather'")
  },
  "the models are the ones that are on in T3 Code"() {
    const text = did(MAIN, ["models"])
    has(text, "harbour  (session 40 % used", "gull-5", "crab-2", "--effort low*|high", "eel-3  NOT NOW: the session quota is spent", "fish-39", "and 20 more: 'vstack models reef'")
    lacks(text, "old-1", "fish-40")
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
    has(said, "Now call delegate_task")
    const asked = call(said)
    same([asked.role, asked.target, asked.isolation], ["implementation", { providerInstanceId: "harbour", model: "gull-5", options: { effort: "high" } }, "shared"], "the call of T3 Code")
    assert(asked.task.length < 300 && asked.task.includes("vstack brief TD-001-A1"), "the agent gets one line", asked.task)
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
    has(did("chat:gull", ["brief", "TD-001-A3"]), "It was done and it is not right yet", "it has to say HIGH", "(branch high)")
    commit("HIGH")
    did("chat:gull", ["attempt", "report", "TD-001-A3", "--kind", "result", "--check", "1=cmd: cat tide.txt", "--check", "2=one line"], "RESULT: SUCCEEDED\n")
    did(MAIN, ["task", "deliver", "TD-001", "--pass", "all"])
    did(MAIN, ["task", "accept", "TD-001"])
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
    did(MAIN, ["task", "accept", "TD-003"])
    add("Not reviewed", "--reviews", "asked")
    has(write("TD-004", "four"), "next: vstack task accept TD-004")
    did(MAIN, ["task", "accept", "TD-004"])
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
    const server = spawn(exe, ["mcp"], { cwd: app, env: { ...env, T3CODE_THREAD_ID: MAIN } })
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
    const use = async (name, args) => { const said = await ask("tools/call", { name, arguments: args }); return { bad: said.isError === true, text: said.content[0].text } }
    try {
      const met = await ask("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "check", version: "1" } })
      server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`)
      const { tools } = await ask("tools/list", {})
      same(tools.map((tool) => tool.name), ["coordinate", "brief", "run"], "the tools")
      read.tools = JSON.stringify(tools).length + met.instructions.length
      has((await use("coordinate", {})).text, "You coordinate tide (TD)")
      has((await use("coordinate", { topic: "integration" })).text, "--kind integration")
      const odd = `It's "$HOME" \\ año\nand more`
      await use("run", { args: ["task", "add", "--title", "By MCP", "--goal", odd, "--acceptance", "a"] })
      same(JSON.parse((await use("run", { args: ["task", "show", "TD-010", "--json"] })).text).goal, odd, "no shell touches the words")
      await use("run", { args: ["delegate", "TD-010", "--kind", "research", "--to", "harbour:gull-5", "--why", "x"] })
      has((await use("brief", { attempt: "TD-010-A1" })).text, "Change no product code")
      same((await use("run", { args: ["attempt", "report", "TD-010-A1", "--kind", "result", "--done"], input: "RESULT: SUCCEEDED\nmañana\n" })).bad, false, "the input reaches the command")
      has((await use("run", { args: ["attempt", "show", "TD-010-A1", "--reports"] })).text, "mañana")
      for (const args of [["app"], ["serve"], ["mcp"], ["run", "--", "node"], ["setup"]]) {
        const said = await use("run", { args })
        assert(said.bad && said.text.includes("needs a terminal"), `${args[0]} is for a terminal`, said)
      }
      assert((await use("run", { args: ["nope"] })).bad, "a command that is none is an error")
      assert((await use("run", { args: "task" })).bad, "words that are no list are an error")
      same(broken, [], "only messages go out")
    } finally {
      server.stdin.end()
      same(await new Promise((done) => server.on("exit", done)), 0, "it ends when its client goes")
    }
  },
}

let failed = 0
for (const [name, run] of Object.entries(stories)) {
  try { await run(); console.log(`ok   ${name}`) } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${error.message}`); break }
}
rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
console.log(`to read, in bytes: ${Object.entries(read).map(([who, bytes]) => `${who} ${bytes}`).join(", ")}`)
process.exit(failed ? 1 : 0)
