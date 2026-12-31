// node --no-warnings src/web/check/launcher.mjs VSTACK_EXE LAUNCHER_EXE : what Claude is started with through the launcher, with a Claude
// that is a small program of this check itself, a board of its own and nothing of T3 Code. It ends with how much later Claude starts.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { performance } from "node:perf_hooks"
import { DatabaseSync } from "node:sqlite"
import { assert, same } from "./person.mjs"

const [exe, launcher] = process.argv.slice(2, 4).map((path) => resolve(path)), dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-launcher-"))), home = join(dir, "home")
const put = (name, text) => { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), text) }
put("home/config.yaml", "serve:\n  autoStart: false\n")
put("claude.cs", `using System; using System.Diagnostics; using System.Threading;
class Claude { static int Main(string[] words) {
  string does = Environment.GetEnvironmentVariable("DOES");
  if (does == "nothing") return 0;
  if (does == "crash") return unchecked((int)0xC0000005);
  if (does == "talk") { Console.Out.Write(Console.In.ReadToEnd()); Console.Error.Write("aside"); return 7; }
  if (does == "stay") { var info = new ProcessStartInfo("ping", "-n 30 127.0.0.1") { UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardInput = true };
    Console.WriteLine(Process.GetCurrentProcess().Id + " " + Process.Start(info).Id); Console.Out.Flush(); Thread.Sleep(30000); return 0; }
  Console.OutputEncoding = new System.Text.UTF8Encoding(false); Console.WriteLine(Environment.CommandLine); foreach (var word in words) Console.WriteLine(word); return 0; } }`)
mkdirSync(join(dir, "bin"))
execFileSync(join(process.env.SystemRoot, "Microsoft.NET/Framework64/v4.0.30319/csc.exe"), ["-nologo", `-out:${join(dir, "bin", "claude.exe")}`, join(dir, "claude.cs")])
const claude = join(dir, "bin", "claude.exe"), project = join(dir, "quay")
for (const skill of ["vstack", "sail", "knot"]) put(`claude/skills/${skill}/SKILL.md`, `---\nname: ${skill}\ndescription: x\n---\n`)
put("quay/.claude/skills/tide/SKILL.md", "---\nname: tide\ndescription: x\n---\n")
const env = { ...process.env, PATH: `${join(dir, "bin")};${process.env.SystemRoot}\\System32`, VSTACK_HOME: home, NF_HOME: join(dir, "nf"), LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: join(dir, "none"), NF_T3_STATE: join(dir, "none"), VSTACK_PI_SESSIONS: join(dir, "pi"), VSTACK_OFFLINE: "1", CLAUDE_CONFIG_DIR: join(dir, "claude"), DOES: "" }
delete env.Path
const MAIN = "mcp:0a1b", OTHER = "thread:delegated-task:command%3Amcp%3A9f"
const vstack = (thread, ...args) => { const made = spawnSync(exe, args, { cwd: project, encoding: "utf8", env: { ...env, PATH: process.env.PATH, T3CODE_THREAD_ID: thread } }); assert(made.status === 0, `vstack ${args.join(" ")}`, made.stderr + made.stdout); return made }
// As T3 Code 0.1.19 writes them.
const chat = ["--output-format", "stream-json", "--verbose", "--input-format", "stream-json", "--thinking=adaptive", "--model=claude-opus-5-6", "--allowedTools=mcp__t3-code__*", "--tools=default", "--permission-mode=bypassPermissions", `--add-dir=${dir}\\año nuevo\\`, "--settings", '{"fastMode":false,"showThinkingSummaries":true}']
const start = (thread, args = chat, more = {}, program = launcher) => spawnSync(program, args, { cwd: project, encoding: "utf8", windowsHide: true, ...more, env: { ...env, ...(thread ? { T3CODE_THREAD_ID: thread } : {}), ...more.env } })
const words = (made) => made.stdout.replaceAll("\r", "").trimEnd().split("\n").slice(1)
const settings = (made) => JSON.parse(words(made).find((word) => word.startsWith("--settings=")).slice("--settings=".length))
const isLight = (made) => words(made).includes("--tools=ToolSearch")
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const gone = async (pid) => { for (let i = 0; i < 50 && alive(pid); i++) await pause(50); return !alive(pid) }
const middle = (list) => list.sort((a, b) => a - b)[list.length >> 1]

let failed = 0
const story = async (name, run) => { try { await run(); console.log(`ok   ${name}`) } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${error.message}`) } }

execFileSync("git", ["init", "-q", "-b", "main", project])
vstack("", "init", "--name", "quay", "--prefix", "QY")
vstack(MAIN, "coordinate")

await story("any other chat starts with the very words it was given", () => {
  const odd = ["a b", 'say "hi"', "back\\slash\\", 'end\\"', "", "ñ — 🚢", "%PATH%", "a\tb", "^&|<>"]
  for (const [thread, args] of [[OTHER, chat], [OTHER, odd], ["", chat], [MAIN, ["--version"]], [MAIN, odd]]) {
    const direct = start(thread, args, {}, claude), through = start(thread, args)
    same(through.stdout.slice(through.stdout.indexOf("claude.exe") + 10).replace(/^"/, ""), direct.stdout.slice(direct.stdout.indexOf("claude.exe") + 10).replace(/^"/, ""), `${thread} ${args[0]}`)
    same(through.stderr, "", "it says nothing")
  }
})
await story("the chat that coordinates starts with VeinStack and T3 Code only, and keeps what T3 Code set", () => {
  const made = start(MAIN), said = words(made)
  for (const word of ["--strict-mcp-config", "--no-chrome", "--tools=ToolSearch", "--allowedTools=mcp__t3-code__*", `--add-dir=${dir}\\año nuevo\\`, "--permission-mode=bypassPermissions"]) assert(said.includes(word), `it has ${word}`, said)
  assert(!said.includes("--tools=default") && !said.includes("--settings"), "nothing is said twice", said)
  same(settings(made), { fastMode: false, showThinkingSummaries: true, disableClaudeAiConnectors: true, disableBundledSkills: true, syncClaudeAiSkills: false, skillOverrides: { knot: "off", sail: "off", tide: "off" } }, "the settings")
  same(made.stderr, "", "it says nothing")
})
await story("settings in a file are kept too, and what is not settings starts everything and is told once", () => {
  put("own.json", '{"fastMode":true}')
  const plain = chat.slice(0, -2)
  same(settings(start(MAIN, [...plain, `--settings=${join(dir, "own.json")}`])).fastMode, true, "the file")
  same(isLight(start(MAIN, plain)), true, "without settings")
  const made = start(MAIN, [...plain, "--settings", "{oops"])
  assert(!isLight(made) && words(made).includes("{oops"), "it starts as it was", made.stdout)
  assert(made.stderr.includes("this chat starts with all its tools"), "it says so", made.stderr)
  assert(vstack(MAIN, "status").stderr.includes("ALL TOOLS"), "the coordinator is told")
  assert(!vstack(MAIN, "status").stderr.includes("ALL TOOLS"), "only once")
})
await story("streams, exit codes and a Claude that npm installed", () => {
  const text = "línea\n".repeat(20_000), talked = start(OTHER, chat, { input: text, env: { DOES: "talk" } })
  same([talked.stdout === text, talked.stderr, talked.status], [true, "aside", 7], "what it reads and writes")
  same(start(MAIN, chat, { env: { DOES: "crash" } }).status, 0xc0000005, "a crash")
  const npm = join(dir, "npm/node_modules/@anthropic-ai/claude-code/bin"); mkdirSync(npm, { recursive: true }); copyFileSync(claude, join(npm, "claude.exe"))
  assert(start(OTHER, chat, { env: { PATH: join(dir, "npm") } }).stdout.includes("@anthropic-ai"), "npm")
  const none = start(OTHER, chat, { env: { PATH: "", USERPROFILE: dir } })
  same([none.status, none.stderr.includes("claude.exe is not in PATH")], [127, true], "no Claude at all")
})
await story("nothing is left behind, whoever is ended first", async () => {
  const open = async () => { const own = spawn(launcher, chat, { cwd: project, windowsHide: true, env: { ...env, T3CODE_THREAD_ID: OTHER, DOES: "stay" } }); const [pid, child] = String(await new Promise((done) => own.stdout.once("data", done))).trim().split(" ").map(Number); return { own, pid, child } }
  const [one, two] = await Promise.all([open(), open()])
  one.own.kill()
  assert(await gone(one.pid), "Claude ends with the launcher")
  assert(alive(one.child), "what Claude started is not touched, as without the launcher")
  process.kill(two.pid)
  assert(await gone(two.own.pid), "the launcher ends with Claude")
  for (const { child } of [one, two]) process.kill(child)
})
await story("a board that is missing, broken or locked starts everything, and says so when it is back", () => {
  const file = join(home, "veinstack.db"), away = join(dir, "away"); mkdirSync(away)
  const files = readdirSync(home).filter((name) => name.startsWith("veinstack.db"))
  for (const name of files) renameSync(join(home, name), join(away, name))
  const missing = start(MAIN); assert(!isLight(missing) && missing.stderr.includes("cannot be"), "missing", missing)
  same(existsSync(file), false, "it makes no board")
  writeFileSync(file, "not a database ".repeat(500))
  const broken = start(MAIN); assert(!isLight(broken) && broken.stderr.includes("cannot be"), "broken", broken)
  rmSync(file); for (const name of files) renameSync(join(away, name), join(home, name))
  assert(vstack(MAIN, "status").stderr.includes("ALL TOOLS"), "the coordinator is told")
  same(isLight(start(MAIN)), true, "it is back")
  const writer = new DatabaseSync(file); writer.exec("BEGIN IMMEDIATE"); same(isLight(start(MAIN)), true, "somebody is writing"); writer.exec("ROLLBACK")
  writer.close()
  const own = new DatabaseSync(file); own.exec("PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = DELETE; BEGIN EXCLUSIVE")
  const at = performance.now(), locked = start(MAIN); own.exec("ROLLBACK; PRAGMA journal_mode = WAL"); own.close()
  assert(!isLight(locked) && performance.now() - at < 2000, "a board that somebody keeps for themselves", locked)
  const none = start(MAIN, chat, { env: { VSTACK_HOME: join(dir, "nowhere") } })
  same([isLight(none), existsSync(join(dir, "nowhere"))], [false, false], "a computer without VeinStack")
})
await story("a chat that no longer coordinates has its tools back", () => {
  vstack(OTHER, "coordinate", "--take-over")
  same([isLight(start(MAIN)), isLight(start(OTHER))], [false, true], "who is light")
})
await story("how much later Claude starts", () => {
  const measure = {}
  for (const [name, thread, args] of [["another chat", MAIN, chat], ["the coordinator", OTHER, chat], ["claude --version", "", ["--version"]]]) {
    const direct = [], through = []
    for (let i = 0; i < 21; i++) for (const [list, program] of [[direct, claude], [through, launcher]]) { const at = performance.now(); start(thread, args, { env: { DOES: "nothing" }, stdio: "ignore" }, program); list.push(performance.now() - at) }
    measure[name] = middle(through) - middle(direct)
    console.log(`     ${name}: ${middle(direct).toFixed(1)} ms by itself, ${middle(through).toFixed(1)} ms through the launcher, ${measure[name].toFixed(1)} more`)
  }
  for (const [name, more] of Object.entries(measure)) assert(more <= 20, `${name} starts at most 20 ms later`, more)
})

rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
process.exit(failed ? 1 : 0)
