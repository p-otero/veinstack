// node src/web/check/update.mjs VSTACK_EXE NEWER_EXE [--install] : how another version takes the place of a program that is being used, with
// a home and a folder of their own. The background board starts again by itself, and the chat of an agent goes on with the newer one without
// closing. With --install it also makes both installers, installs one over the other and removes it: that writes in the applications and
// the PATH of this account, and leaves them as they were.
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { fileURLToPath } from "node:url"
import { assert, same } from "./person.mjs"

const [older, newer] = process.argv.slice(2, 4).map((path) => resolve(path)), installs = process.argv.includes("--install")
const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-up-"))), home = join(dir, "home"), person = join(dir, "person")
for (const name of ["home", "person", "local"]) mkdirSync(join(dir, name))
writeFileSync(join(home, "config.yaml"), "serve:\n  autoStart: false\n")
const absent = join(dir, "absent")
const env = { ...process.env, VSTACK_HOME: home, NF_HOME: absent, USERPROFILE: person, HOME: person, LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: absent, NF_T3_STATE: absent, VSTACK_PI_SESSIONS: absent, NF_PI_SESSIONS: absent, VSTACK_OFFLINE: "1" }
const versionOf = (exe) => execFileSync(exe, ["--version"], { encoding: "utf8", env }).trim().split(" ")[1]
const [before, after] = [versionOf(older), versionOf(newer)]
const until = async (what, ms, seen) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((done) => setTimeout(done, 200))) { const found = await seen(); if (found) return found }
  assert(false, what)
}
const freePort = () => new Promise((done) => { const server = createServer().listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => done(port)) }) })
const oldOnes = (folder) => readdirSync(folder).filter((name) => name.startsWith("vstack.old-"))
/** As `vstack update` does it once the new program has come. */
const change = (exe) => { renameSync(exe, join(dirname(exe), "vstack.old-1.exe")); copyFileSync(newer, exe) }

/** An agent whose chat stays open. */
const chats = []
const agent = (exe) => {
  const child = spawn(exe, ["mcp"], { cwd: dir, env, stdio: ["pipe", "pipe", "inherit"] }), waiting = new Map()
  chats.push(child)
  let last = 0
  createInterface({ input: child.stdout }).on("line", (line) => { const { id, ...said } = JSON.parse(line); waiting.get(id)?.(said) })
  const ask = (method, params) => new Promise((done) => { waiting.set(++last, done); child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: last, method, params })}\n`) })
  return {
    ready: () => ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "check", version: "1" } }),
    run: async (words, input) => { const { result } = await ask("tools/call", { name: "run", arguments: { commands: [words], ...(input && { input }) } }); return { good: !result.isError, text: result.content[0].text } },
    leave: () => new Promise((done) => { child.on("exit", done); child.stdin.end() }),
  }
}

const stories = {
  async "the board starts again as the newer one, and a chat that was open goes on with it"() {
    const folder = join(dir, "program"), exe = join(folder, "vstack.exe"), port = await freePort()
    mkdirSync(folder); copyFileSync(older, exe)
    const read = async (path) => { try { return await (await fetch(`http://localhost:${port}/api/${path}`)).json() } catch { return null } }
    const chat = agent(exe)
    await chat.ready()
    same((await chat.run(["--version"])).text, `vstack ${before}`, "the chat speaks with the first version")
    execFileSync(exe, ["serve", "--background", "--port", `${port}`], { env, cwd: dir })
    try {
      same((await read("update")).state, "current", "without asking outside there is nothing new")
      change(exe)
      same((await read("update")).state, "restarting", "the page hears that the program has changed")
      same((await chat.run(["--version"])).text, `vstack ${after}`, "the same chat already gets the newer one")
      const refused = await chat.run(["task", "show", "NO-001"])
      assert(!refused.good && refused.text !== "", "a command that fails fails there too", refused.text)
      const told = await chat.run(["policy", "check"], "nonsense")
      assert(!told.good && !told.text.includes("no catalog"), "what a command is given reaches it", told.text)
      await until("the board did not start again", 60_000, async () => (await read("health"))?.version === after)
      same((await read("update")).state, "current", "and for it there is nothing new")
    } finally { spawnSync(exe, ["serve", "stop"], { env, cwd: dir }) }
    await chat.leave()
    execFileSync(exe, ["serve", "--background", "--port", `${port}`], { env, cwd: dir })
    await until("the old program stays", 15_000, () => oldOnes(folder).length === 0)
    spawnSync(exe, ["serve", "stop"], { env, cwd: dir })
  },
  async "the installer goes over a program that is being used, and what it puts it takes away"() {
    if (!installs) return "only with --install"
    const root = fileURLToPath(new URL("../../..", import.meta.url)), blood = process.env.BLOOD ?? "blood", folder = join(dir, "Installed here"), exe = join(folder, "vstack.exe")
    const setups = [older, newer].map((program) => execFileSync(blood, ["run", "vstack.pack.main", "--", "installer", program, dir], { cwd: root, encoding: "utf8" }).trim().split(/\r?\n/).at(-1))
    const windows = (script, more = {}) => execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8", env: { ...process.env, ...more } }).trim()
    const readPath = () => windows("(Get-Item HKCU:\\Environment).GetValue('Path', '', 'DoNotExpandEnvironmentNames')")
    const shown = () => windows("(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{8C2B0E57-6F0C-4E0B-9B43-5D7E3A1C9F26}_is1' -ErrorAction SilentlyContinue).DisplayVersion")
    assert(shown() === "", "VeinStack is installed in this account, and this check would remove it")
    const entry = join(person, "AppData/Roaming/Microsoft/Windows/Start Menu/Programs/VeinStack.lnk"), path = readPath()
    const folders = () => readPath().split(";").filter(Boolean)
    const install = (setup) => execFileSync(setup, ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", `/DIR=${folder}`, "/TASKS=path,skills"], { env })
    const links = () => [".agents", ".claude"].flatMap((name) => { const place = join(person, name, "skills"); return existsSync(place) ? readdirSync(place) : [] })
    const remove = () => execFileSync(join(folder, "unins000.exe"), ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"], { env })
    try {
      install(setups[0])
      same([versionOf(exe), shown(), existsSync(entry)], [before, before, true], "the first one is there and Windows lists it")
      assert(folders().filter((own) => own === folder).length === 1, "terminals find it")
      same([links(), existsSync(join(person, ".claude/skills/vstack/SKILL.md"))], [["vstack", "vstack"], true], "agents have its skill")
      execFileSync("git", ["init", "-q", join(dir, "tide")])
      execFileSync(exe, ["init", "--name", "tide", "--prefix", "TD"], { env, cwd: join(dir, "tide"), stdio: "pipe" })
      const chat = agent(exe)
      await chat.ready()
      install(setups[1])
      same([versionOf(exe), shown(), oldOnes(folder).length], [after, after, 1], "the second one takes its place while a chat uses it")
      same((await chat.run(["--version"])).text, `vstack ${after}`, "and that chat goes on with it")
      assert(folders().filter((own) => own === folder).length === 1, "it is in the PATH once")
      await chat.leave()
      execFileSync(exe, ["serve", "--background", "--port", `${await freePort()}`], { env, cwd: dir })
      remove()
      await until("the program stays", 60_000, () => !existsSync(folder) && shown() === "")
      same([links(), folders(), existsSync(entry), existsSync(join(env.LOCALAPPDATA, "VeinStack"))], [[], path.split(";").filter(Boolean), false, false], "nothing of it is left")
      assert(existsSync(join(home, "veinstack.db")) && !existsSync(join(home, "serve", "stopped")), "but the tasks", readdirSync(home).join())
    } finally {
      if (shown() !== "") { remove(); await until("it is still installed", 60_000, () => shown() === "") }
      if (readPath() !== path) windows("Set-ItemProperty HKCU:\\Environment Path $env:KEPT -Type ExpandString", { KEPT: path })
    }
  },
}

let failed = 0
for (const [name, story] of Object.entries(stories)) {
  try { const left = await story(); console.log(left ? `skipped  ${name}: ${left}` : `ok  ${name}`) } catch (error) { failed++; console.log(`FAILED  ${name}\n  ${error.stack}`) }
}
for (const child of chats) child.kill()
await until("the folder of the check stays", 20_000, () => { try { rmSync(dir, { recursive: true, force: true }); return true } catch { return false } })
process.exit(failed ? 1 : 0)
