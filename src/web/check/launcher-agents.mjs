// node --no-warnings src/web/check/launcher-agents.mjs VSTACK_EXE LAUNCHER_EXE : what Codex and pi are started with through the launcher, with a
// Codex and a pi that are small programs of this check itself, installed as npm does. It ends with how much later they start and answer.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { performance } from "node:perf_hooks"
import { createInterface } from "node:readline"
import { DatabaseSync } from "node:sqlite"
import { assert, same } from "./person.mjs"

const [exe, given] = process.argv.slice(2, 4).map((path) => resolve(path)), dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-agents-"))), home = join(dir, "home"), bin = join(dir, "bin dir"), project = join(dir, "quay")
const put = (name, text) => { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), text) }
const putBin = (name, text) => put(`bin dir/${name}`, text)
put("home/config.yaml", "serve:\n  autoStart: false\n")
mkdirSync(project)
const codex = join(dir, "vstack-codex.exe"), pi = join(dir, "vstack-pi.exe")
for (const path of [codex, pi]) copyFileSync(given, path)
const command = (script) => `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\${script}" %*\r\n`
putBin("codex.cmd", command("codex\\codex.js")); putBin("pi.cmd", command("pi\\cli.js"))
// Says its words, or answers each line with the line itself, as one Codex does with every chat.
const agent = `const words = process.argv.slice(2), does = process.env.DOES
if (does === "crash") process.exit(7)
else if (does === "nothing") process.exit(0)
else if (words[0] === "app-server") {
  if (does === "leave") setTimeout(() => process.exit(9), 300)
  if (does === "stay") console.log(process.pid)
  process.stdin.pipe(process.stdout); process.stdin.on("end", () => { process.stderr.write("aside"); process.exitCode = 3 })
} else { console.log(JSON.stringify(words)); if (does === "talk") process.stdin.pipe(process.stdout) }`
putBin("node_modules/codex/codex.js", agent); putBin("node_modules/pi/cli.js", agent)
put("pi/mcp.json", JSON.stringify({ mcpServers: { vstack: { command: "vstack", args: ["mcp"] }, see: { command: "see" } } }))

const env = { ...process.env, PATH: `${bin};${dirname(process.execPath)};${process.env.SystemRoot}\\System32`, VSTACK_HOME: home, NF_HOME: join(dir, "nf"), LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: join(dir, "none"), NF_T3_STATE: join(dir, "none"), VSTACK_PI_SESSIONS: join(dir, "none"), VSTACK_OFFLINE: "1", PI_CODING_AGENT_DIR: join(dir, "pi"), DOES: "" }
delete env.Path
const MAIN = "mcp:0a1b", OTHER = "thread:delegated-task:command%3Amcp%3A9f", KEY = "shell_environment_policy.set.T3CODE_THREAD_ID"
const vstack = (thread, ...args) => { const made = spawnSync(exe, args, { cwd: project, encoding: "utf8", env: { ...env, PATH: process.env.PATH, T3CODE_THREAD_ID: thread } }); assert(made.status === 0, `vstack ${args.join(" ")}`, made.stderr + made.stdout); return made }
const start = (program, thread, args, more = {}) => spawnSync(program, args, { cwd: project, encoding: "utf8", windowsHide: true, timeout: 20_000, ...more, env: { ...env, ...(thread ? { T3CODE_THREAD_ID: thread } : {}), ...more.env } })
const words = (made) => JSON.parse(made.stdout.split("\n")[0])
const chat = ["--mode", "rpc", "--session", `${dir}\\año nuevo\\s.jsonl`, "--tools", "read,bash", "--extension", join(dir, "t3.ts")]
const isLight = (made) => words(made).includes("--no-skills")

/** A Codex that serves, as T3 Code has it: what it is told, and what reaches it. */
const serve = (more = {}, program = codex, before = []) => {
  const own = spawn(program, [...before, "app-server", "-c", "a=1"], { cwd: project, windowsHide: true, env: { ...env, ...more } }), waits = []
  let err = ""; own.stderr.on("data", (data) => { err += data })
  createInterface({ input: own.stdout }).on("line", (line) => waits.shift()?.(line))
  return { own, line: () => new Promise((done) => waits.push(done)), tell(text) { const got = this.line(); own.stdin.write(`${text}\n`); return got }, end: () => new Promise((done) => { own.once("close", (code) => done({ code, err })); own.stdin.end() }) }
}
const SHELLESS = "features.shell_tool"
const opening = (thread, config = {}, method = "thread/start") => JSON.stringify({ id: 7, method, params: { cwd: project, config: { "features.async_compaction": true, [KEY]: thread, "mcp_servers.repl.env.A": "1", "mcp_servers.vstack": { command: "vstack", args: ["mcp"] }, "mcp_servers.t3-code": { url: "http://x" }, ...config } } })
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const gone = async (pid) => { for (let i = 0; i < 60 && alive(pid); i++) await pause(50); return !alive(pid) }
const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1]

let failed = 0
const story = async (name, run) => { try { await run(); console.log(`ok   ${name}`) } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${error.message}`) } }

execFileSync("git", ["init", "-q", "-b", "main", project])
vstack("", "init", "--name", "quay", "--prefix", "QY")
vstack(MAIN, "coordinate")

await story("pi: any other chat, and what is not a chat, starts with the very words it was given", () => {
  for (const [thread, args] of [[OTHER, chat], ["", chat], [MAIN, ["--version"]], [MAIN, ["--mode", "rpc", "--no-tools"]], [OTHER, ["a b", 'say "hi"', "back\\", "", "ñ 🚢", "%PATH%", "^&|<>"]]]) {
    const made = start(pi, thread, args)
    same(words(made), args, `${thread} ${args[0]}`); same(made.stderr, "", "it says nothing")
  }
})
await story("pi: the chat that coordinates has VeinStack and T3 Code, without a shell, files or skills", () => {
  const made = start(pi, MAIN, chat), said = words(made), tools = said[said.indexOf("--tools") + 1].split(",")
  same(said.slice(0, 6), ["--mode", "rpc", "--session", `${dir}\\año nuevo\\s.jsonl`, "--extension", join(dir, "t3.ts")], "what T3 Code set")
  for (const tool of ["mcp__vstack__*", "mcp__t3-code__delegate_task", "mcp__t3-code__t3_thread_send"]) assert(tools.includes(tool), tool, tools)
  assert(said.filter((word) => word === "--tools").length === 1 && !tools.some((tool) => /^(read|bash|edit|write|powershell|codemode)$/.test(tool) || /see/.test(tool)), "nothing else", tools)
  same(made.stderr, "", "it says nothing")
})
await story("pi: without VeinStack in its list it starts everything, and the coordinator is told once", () => {
  put("empty/mcp.json", "{}")
  const made = start(pi, MAIN, chat, { env: { PI_CODING_AGENT_DIR: join(dir, "empty") } })
  assert(!isLight(made) && made.stderr.includes("no MCP server of VeinStack"), "it starts whole", made)
  assert(vstack(MAIN, "status").stderr.includes("ALL TOOLS"), "told"); assert(!vstack(MAIN, "status").stderr.includes("ALL TOOLS"), "once")
  put("quay/.pi/mcp.json", JSON.stringify({ mcpServers: { "my-board": { command: "C:\\x\\vstack.exe" } } }))
  assert(start(pi, MAIN, chat, { env: { PI_CODING_AGENT_DIR: join(dir, "empty") } }).stdout.includes("mcp__my_board__*"), "the list of the project counts")
  rmSync(join(project, ".pi"), { recursive: true })
})
await story("Codex: one process, two chats at once, only the one that coordinates is light", async () => {
  const one = serve(), light = one.tell(opening(MAIN)), whole = one.tell(opening(OTHER)), [a, b] = await Promise.all([light, whole])
  same(b, opening(OTHER), "the other chat, letter by letter")
  const { config } = JSON.parse(a).params
  same([config[SHELLESS], config["features.unified_exec"], config["agents.enabled"], config["mcp_servers.repl.enabled"], config.web_search, config.skills], [false, false, false, false, "disabled", { include_instructions: false }], "what it loses")
  same([config["features.async_compaction"], config["mcp_servers.t3-code"], config["mcp_servers.vstack"]], [true, { url: "http://x" }, { command: "vstack", args: ["mcp"] }], "what it keeps")
  for (const method of ["thread/resume", "thread/fork"]) same(JSON.parse(await one.tell(opening(MAIN, {}, method))).params.config[SHELLESS], false, method)
  for (const line of ['{"id":1,"method":"initialize"}', "not json", "", `{"method":"turn/start","params":{"text":"\\"thread/start\\" ${KEY} ñ🚢"}}`, `{"method":"turn/start","params":"${"x".repeat(3_000_000)}"}`]) assert(await one.tell(line) === line, "any other line passes as it is", line.slice(0, 80))
  same(await one.end(), { code: 3, err: "aside" }, "its errors and how it ends")
})
await story("Codex: without VeinStack among its servers a chat starts whole", async () => {
  const one = serve(), line = opening(MAIN, { "mcp_servers.vstack": undefined })
  same(await one.tell(line), line, "as it was"); assert((await one.end()).err.includes("no MCP server of VeinStack"), "it says so")
  assert(vstack(MAIN, "status").stderr.includes("ALL TOOLS"), "told")
  const own = serve(), text = opening(MAIN, { "mcp_servers.vstack": undefined, "mcp_servers.vstack.env.A": "1" })
  same(JSON.parse(await own.tell(text)).params.config[SHELLESS], false, "VeinStack in Codex's own settings counts"); await own.end()
})
await story("Codex and pi: what is not a chat, exit codes, any .cmd, and none at all", () => {
  same(words(start(codex, MAIN, ["--version", "a b"])), ["--version", "a b"], "codex --version")
  same([start(codex, "", ["x"], { env: { DOES: "crash" } }).status, start(pi, OTHER, chat, { env: { DOES: "crash" } }).status], [7, 7], "exit codes")
  same(start(pi, OTHER, chat, { input: "línea\n", env: { DOES: "talk" } }).stdout.split("\n")[1], "línea", "what pi reads")
  put("own/pi.cmd", "@echo mine %1\r\n")
  same(start(pi, OTHER, ["--version"], { env: { PATH: `${join(dir, "own")};${env.PATH}` } }).stdout.trim(), "mine --version", "a .cmd of the person")
  for (const [program, name] of [[codex, "codex"], [pi, "pi"]]) { const none = start(program, OTHER, ["x"], { env: { PATH: "" } }); same([none.status, none.stderr.includes(`${name} is not in PATH`)], [127, true], name) }
})
await story("Codex: nothing is left behind, whoever is ended first", async () => {
  const left = serve({ DOES: "leave" }), code = await new Promise((done) => left.own.once("close", done)); same(code, 9, "the launcher ends with Codex")
  const one = serve({ DOES: "stay" }), pid = Number(await one.line()); one.own.kill(); assert(await gone(pid), "Codex ends with the launcher")
  const two = serve({ DOES: "stay" }), other = Number(await two.line()), ended = new Promise((done) => two.own.once("close", done)); process.kill(other); await ended
})
await story("a board that is missing, broken or locked starts everything in both", async () => {
  const file = join(home, "veinstack.db"), away = join(dir, "away.db"), whole = async (what) => {
    const made = start(pi, MAIN, chat); assert(!isLight(made) && made.stderr.includes("starts with all its tools"), `pi, ${what}`, made)
    const one = serve(); same(await one.tell(opening(MAIN)), opening(MAIN), `Codex, ${what}`); assert((await one.end()).err.includes("starts with all its tools"), `Codex says so, ${what}`)
  }
  const checkpoint = new DatabaseSync(file); checkpoint.exec("PRAGMA wal_checkpoint(TRUNCATE)"); checkpoint.close()
  renameSync(file, away); await whole("missing")
  writeFileSync(file, "not a database ".repeat(500)); await whole("broken")
  rmSync(file); renameSync(away, file)
  const own = new DatabaseSync(file); own.exec("PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = DELETE; BEGIN EXCLUSIVE"); await whole("locked"); own.exec("ROLLBACK; PRAGMA journal_mode = WAL"); own.close()
  assert(isLight(start(pi, MAIN, chat)), "it is back")
})
await story("a chat that no longer coordinates has its tools back, in the same Codex too", async () => {
  const one = serve(); same(JSON.parse(await one.tell(opening(MAIN))).params.config[SHELLESS], false, "before")
  vstack(OTHER, "coordinate", "--take-over")
  same(await one.tell(opening(MAIN)), opening(MAIN), "after"); same(JSON.parse(await one.tell(opening(OTHER))).params.config[SHELLESS], false, "who coordinates now"); await one.end()
  same([isLight(start(pi, MAIN, chat)), isLight(start(pi, OTHER, chat))], [false, true], "pi")
})
await story("how much later they start and answer", async () => {
  const scripts = { [codex]: "codex", [pi]: "pi" }, most = {}, quiet = { env: { DOES: "nothing" }, stdio: "ignore" }
  const script = (program) => join(bin, "node_modules", scripts[program], program === codex ? "codex.js" : "cli.js")
  for (const [name, program, thread, args] of [["pi, another chat", pi, MAIN, chat], ["pi, the coordinator", pi, OTHER, chat], ["Codex, which serves all", codex, "", ["app-server"]], ["codex --version", codex, "", ["--version"]]]) {
    const node = [], shell = [], through = []
    for (let i = 0; i < 21; i++) {
      const timed = (list, run) => { const at = performance.now(); run(); list.push(performance.now() - at) }
      timed(node, () => start(process.execPath, thread, [script(program), ...args], quiet))
      timed(shell, () => start(`"${join(bin, `${scripts[program]}.cmd`)}"`, thread, args.map((word) => `"${word}"`), { ...quiet, shell: true }))
      timed(through, () => start(program, thread, args, quiet))
    }
    most[name] = middle(through) - middle(node)
    console.log(`     ${name}: ${middle(node).toFixed(1)} ms with Node alone, ${middle(shell).toFixed(1)} as T3 Code starts it, ${middle(through).toFixed(1)} through the launcher: ${most[name].toFixed(1)} more than Node`)
  }
  const direct = serve({}, process.execPath, [script(codex)]), one = serve(), times = { direct: [], whole: [], light: [] }
  await direct.tell("{}"); await one.tell("{}")
  for (let i = 0; i < 41; i++) for (const [list, who, line] of [[times.direct, direct, opening(MAIN)], [times.whole, one, opening(MAIN)], [times.light, one, opening(OTHER)]]) { const at = performance.now(); await who.tell(line); list.push(performance.now() - at) }
  await direct.end(); await one.end()
  for (const [name, list] of [["another chat", times.whole], ["the coordinator", times.light]]) { most[`Codex opens ${name}`] = middle(list) - middle(times.direct); console.log(`     Codex opens ${name}: ${most[`Codex opens ${name}`].toFixed(1)} ms more`) }
  for (const [name, more] of Object.entries(most)) assert(more <= 20, `${name}: at most 20 ms`, more)
})

rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
process.exit(failed ? 1 : 0)
