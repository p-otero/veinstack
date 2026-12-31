// node --no-warnings src/web/check/command.mjs VSTACK_EXE : how the launcher gets into the settings of T3 Code and out of them, with an
// invented T3 Code (its settings and its data, that this check writes), a Claude, a Codex and a pi of this check itself and a home and a folder of their own.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { assert, same } from "./person.mjs"

const exe = resolve(process.argv[2]), root = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-command-")))
mkdirSync(join(root, "bin"))
writeFileSync(join(root, "claude.cs"), `class Claude { static int Main() { System.Console.WriteLine("2.0.0 (Claude Code)"); return 0; } }`)
execFileSync(join(process.env.SystemRoot, "Microsoft.NET/Framework64/v4.0.30319/csc.exe"), ["-nologo", `-out:${join(root, "bin", "claude.exe")}`, join(root, "claude.cs")])
/** Folders with that Claude and the agents named, before a PATH without the real ones. */
const pathWith = (...agents) => {
  const folder = join(root, ["bin", ...agents].join("-"))
  mkdirSync(folder, { recursive: true })
  for (const agent of ["claude", ...agents]) if (!existsSync(join(folder, `${agent}.exe`))) copyFileSync(join(root, "bin", "claude.exe"), join(folder, `${agent}.exe`))
  const others = (process.env.PATH ?? process.env.Path).split(";").filter((at) => at && !["claude", "codex", "pi"].some((agent) => [".exe", ".cmd"].some((end) => existsSync(join(at, agent + end)))))
  return [folder, ...others].join(";")
}
const pause = (ms) => new Promise((done) => setTimeout(done, ms))
const until = async (what, ms, seen) => { for (const end = Date.now() + ms; Date.now() < end; await pause(200)) if (await seen()) return; assert(false, what) }
const freePort = () => new Promise((done) => { const server = createServer().listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => done(port)) }) })

/** A person with a T3 Code of their own. */
const person = (name, settings = { zeta: 1, providerInstances: { claudeAgent: { driver: "claudeAgent", enabled: true } } }) => {
  const dir = join(root, name), userdata = join(dir, "t3/userdata"), state = join(userdata, "statev2.sqlite"), file = join(userdata, "settings.json"), home = join(dir, "home")
  for (const folder of [userdata, home, join(dir, "person")]) mkdirSync(folder, { recursive: true })
  writeFileSync(join(home, "config.yaml"), "serve:\n  autoStart: false\n")
  writeFileSync(file, JSON.stringify(settings))
  const data = new DatabaseSync(state)
  data.exec(`CREATE TABLE orchestration_v2_projection_runs (run_id TEXT, thread_id TEXT, status TEXT, completed_at TEXT, payload_json TEXT DEFAULT '{}');
    CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, title TEXT, created_at TEXT, deleted_at TEXT, archived_at TEXT, payload_json TEXT)`)
  const env = { ...process.env, PATH: pathWith(), USERPROFILE: join(dir, "person"), HOME: join(dir, "person"), VSTACK_HOME: home, NF_HOME: join(dir, "none"), LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: state, NF_T3_STATE: join(dir, "none"), VSTACK_PI_SESSIONS: join(dir, "none"), NF_PI_SESSIONS: join(dir, "none"), VSTACK_OFFLINE: "1" }
  delete env.Path; delete env.T3CODE_THREAD_ID
  const launcherOf = (agent) => join(dir, `local/VeinStack/launcher/vstack-${agent}.exe`), launcher = launcherOf("claude")
  return {
    dir, home, env, launcher, launcherOf, file,
    run: (...args) => { const made = spawnSync(exe, args, { cwd: dir, env, encoding: "utf8", windowsHide: true }); return { code: made.status, text: made.stdout + made.stderr } },
    command: (account = "claudeAgent") => JSON.parse(readFileSync(file, "utf8")).providerInstances?.[account]?.config?.binaryPath ?? "",
    work: () => data.exec("INSERT INTO orchestration_v2_projection_runs (run_id, thread_id, status) VALUES ('r', 't', 'running')"),
    rest: () => data.exec("UPDATE orchestration_v2_projection_runs SET status = 'completed', completed_at = '2026-01-01'"),
    close: () => data.close(),
  }
}

/** The board of that person, in this terminal's own process. */
const board = async (who, during) => {
  const port = await freePort(), own = spawn(exe, ["serve", "--port", `${port}`], { cwd: who.dir, env: who.env, stdio: "ignore", windowsHide: true })
  try { await until("the board did not start", 30_000, async () => { try { return (await fetch(`http://localhost:${port}/api/health`)).ok } catch { return false } }); await during() } finally { const gone = new Promise((done) => own.on("exit", done)); own.kill(); await gone }
}

const stories = {
  async "installing puts it, keeps the rest, and what the person empties stays empty"() {
    const ada = person("ada")
    same(ada.run("launcher", "--auto").code, 0, "it ends well")
    same([ada.command().toLowerCase(), existsSync(ada.launcher), JSON.parse(readFileSync(ada.file, "utf8")).zeta], [ada.launcher.toLowerCase(), true, 1], "it is there")
    const before = readFileSync(ada.file, "utf8")
    same([ada.run("launcher", "--auto").text, readFileSync(ada.file, "utf8")], ["", before], "again there is nothing to do")
    writeFileSync(ada.file, "{}")
    ada.run("launcher", "--auto")
    await board(ada, () => pause(5_000))
    same(ada.command(), "", "nobody puts it back")
    ada.close()
  },
  async "while a chat works nothing changes, and the board does it when it ends"() {
    const bo = person("bo"), before = readFileSync(bo.file, "utf8")
    bo.work()
    const said = bo.run("launcher", "--auto")
    assert(said.text.includes("1 chat works in T3 Code"), "it says so", said.text)
    await board(bo, async () => {
      await pause(4_000)
      same(readFileSync(bo.file, "utf8"), before, "the settings are as they were")
      bo.rest()
      await until("the board did not put it", 30_000, () => bo.command() !== "")
    })
    bo.close()
  },
  async "turning it off waits too, and empties Command before the program goes"() {
    const cy = person("cy")
    cy.run("launcher"); cy.work()
    const now = cy.run("launcher", "off", "--now")
    same([now.code, cy.command() !== "", existsSync(cy.launcher)], [3, true, true], "nothing changes while a chat works")
    assert(cy.run("setup", "--undo").text.includes("which stays"), "nor by taking VeinStack away")
    same([cy.command() !== "", existsSync(cy.launcher)], [true, true], "T3 Code still finds it")
    cy.rest()
    same([cy.run("setup", "--undo").code, cy.command(), existsSync(cy.launcher)], [0, "", false], "then it goes")
    cy.run("launcher", "--auto")
    assert(cy.command() !== "", "and comes back when VeinStack is installed again")
    cy.run("launcher", "off"); cy.run("launcher", "--auto")
    same([cy.command(), existsSync(cy.launcher)], ["", false], "but not when the person turned it off")
    cy.close()
  },
  async "Codex and pi go in and out with Claude, each with its program, and one that is not here waits for the person"() {
    const eve = person("eve", { providerInstances: { claudeAgent: { driver: "claudeAgent" }, pi: { driver: "pi", enabled: true } } }), agents = [["claudeAgent", "claude"], ["codex", "codex"], ["pi", "pi"]]
    const has = () => agents.map(([account, agent]) => eve.command(account).toLowerCase() === eve.launcherOf(agent).toLowerCase())
    eve.env.PATH = pathWith("pi")
    assert(eve.run("launcher", "--auto").text.includes("Claude and pi through VeinStack"), "it names those it starts")
    same([has(), eve.command("codex")], [[true, false, true], ""], "without Codex on the computer, T3 Code goes on looking for it")
    eve.env.PATH = pathWith("codex", "pi"); eve.work()
    const waits = eve.run("launcher").text
    assert(waits.includes("Codex will start through VeinStack"), "only Codex is left, and it waits", waits)
    same(has(), [true, false, true], "nothing changes while a chat works")
    await board(eve, async () => { await pause(3_000); eve.rest(); await until("the board did not put Codex", 30_000, () => has().every(Boolean)) })
    same([eve.run("launcher", "off", "--now").code, agents.map(([account, agent]) => eve.command(account) + existsSync(eve.launcherOf(agent)))], [0, ["false", "false", "false"]], "all go, Command first")
    eve.close()
  },
  async "a Command of the person, a computer without Claude, without T3 Code and other data are left alone"() {
    const own = { providerInstances: { claudeAgent: { driver: "claudeAgent", config: { binaryPath: "D:\\own\\claude.exe" } } } }
    const di = person("di", own); di.run("launcher", "--auto")
    same(di.command(), "D:\\own\\claude.exe", "the person's own")
    const ed = person("ed"); ed.env.PATH = join(process.env.SystemRoot, "System32")
    const none = ed.run("launcher", "--auto")
    same([none.code, ed.command()], [1, ""], "no Claude")
    const flo = person("flo"); delete flo.env.VSTACK_T3_STATE
    assert(flo.run("launcher", "--auto").text.includes("not the usual one"), "a home apart never reaches the T3 Code of the person")
    const gus = person("gus"); gus.env.VSTACK_T3_STATE = join(gus.dir, "nowhere/statev2.sqlite")
    same([gus.run("launcher", "--auto").code, existsSync(join(gus.dir, "nowhere"))], [0, false], "no T3 Code")
    for (const who of [di, ed, flo, gus]) who.close()
  },
}

let failed = 0
await Promise.all(Object.entries(stories).map(async ([name, story]) => { try { await story(); console.log(`ok    ${name}`) } catch (error) { failed++; console.log(`FAIL  ${name}\n      ${error.stack}`) } }))
await until("the folder of the check stays", 20_000, () => { try { rmSync(root, { recursive: true, force: true }); return true } catch { return false } })
process.exit(failed ? 1 : 0)
