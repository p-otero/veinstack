// node --no-warnings src/web/check/ask-coordinator.mjs VSTACK_EXE [--port N] [--shots FOLDER] : from "How it starts" the person asks the
// coordinator of the project, in T3 Code, to propose what has to change. The real program against a T3 Code that is only a script: without a
// coordinator, sent with a comment, with T3 closed and once it is back, and what the chat then proposes. Everything is invented.
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { fakeTailscale } from "./fake-tailscale.ts"
import { start, stopAll } from "../../board/fixtures/servers.mjs"
import { launch, sleep, until } from "./browser.mjs"
import { assert, control, helpers, hit, option, same, seen } from "./person.mjs"

const exe = resolve(process.argv[2]), port = Number(option("--port") ?? 4899), shots = option("--shots")
const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-ask-"))), tailscale = fakeTailscale()
const home = join(dir, "home"), app = join(dir, "harbour"), inbox = join(dir, "inbox")
if (shots) mkdirSync(shots, { recursive: true })
for (const [name, text] of Object.entries({
  "home/config.yaml": "serve:\n  autoStart: false\n", "local/.keep": "", "pi/.keep": "", "inbox/.keep": "",
  "harbour/package.json": JSON.stringify({ name: "harbour", private: true, workspaces: ["apps/*"] }), "harbour/apps/web/package.json": JSON.stringify({ name: "web", private: true, scripts: { dev: "vite" }, devDependencies: { vite: "8" } }),
  // It answers as `t3 thread send --json <thread> -` does, and keeps what it was asked.
  "t3.mjs": `import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
const inbox = ${JSON.stringify(inbox)}
if (existsSync(inbox + "/closed")) { console.error("No running T3 Code server uses C:/harbour/t3."); process.exit(1) }
writeFileSync(inbox + "/" + readdirSync(inbox).length + ".json", JSON.stringify({ args: process.argv.slice(2), text: readFileSync(0, "utf8") }))
console.log(JSON.stringify({ threadId: "chat:harbour", messageId: "m1", delivery: "started", runId: "r1" }))
`,
  "t3.cmd": `@"${process.execPath}" "%~dp0t3.mjs" %*\r\n`,
})) {
  mkdirSync(dirname(join(dir, name)), { recursive: true })
  writeFileSync(join(dir, name), text)
}
const env = {
  ...process.env, ...tailscale.env, VSTACK_HOME: home, LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: join(dir, "statev2.sqlite"), VSTACK_PI_SESSIONS: join(dir, "pi"),
  VSTACK_T3_CLI: join(dir, "t3.cmd"), VSTACK_OFFLINE: "1", VSTACK_DOCKER_CLI: join(dir, "no-docker.exe"),
}
delete env.PORT
const vstack = (args, { input, thread } = {}) => {
  const ran = spawnSync(exe, args, { cwd: app, env: thread ? { ...env, T3CODE_THREAD_ID: thread } : env, encoding: "utf8", input })
  assert(ran.status === 0, `vstack ${args.join(" ")}`, ran.stderr)
  return ran.stdout
}
const got = () => readdirSync(inbox).filter((name) => name.endsWith(".json")).sort().map((name) => JSON.parse(readFileSync(join(inbox, name), "utf8")))
const told = async () => (await fetch(`http://localhost:${port}/api/environments/request?project=HA`)).json()

const ASK = "Ask the coordinator to update it", WORDS = "The web moved to apps/site.\nIt no longer needs Redis."
const LOOKS = { "desktop-dark": ["dark", {}], "phone-dark": ["dark", { width: 390, height: 844, touch: true }], "desktop-light": ["light", {}], "phone-light": ["light", { width: 390, height: 844, touch: true }] }
let chrome = null
const visit = (theme, how) => chrome.open(`http://localhost:${port}/?project=HA&view=environments&tab=start`, { before: helpers, media: { "prefers-color-scheme": theme }, ...how })
const shows = (page, words, ms = 40_000) => until(`"${words}" to show`, () => seen(page, words), ms)
const write = async (page) => { await hit(page, ASK, 20_000); await shows(page, "It goes to"); await page.call("Input.insertText", { text: WORDS.split("\n")[0] }); await page.settle(150) }
/** The same view on a desktop and on a phone, dark and light. */
const picture = async (name, words, doing) => {
  await Promise.all((shots ? Object.entries(LOOKS) : []).map(async ([look, [theme, how]]) => {
    const page = await visit(theme, { ...how, scale: how.touch ? 3 : 2 })
    await shows(page, words)
    await doing?.(page)
    await page.settle(400)
    await page.shot(join(shots, `${name}-${look}.png`))
    same(page.errors, [], "errors on the page")
    await page.close()
  }))
}

try {
  const git = (...args) => execFileSync("git", ["-c", "core.autocrlf=false", "-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", ...args], { cwd: app, env })
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", "A harbour")
  const t3 = new DatabaseSync(env.VSTACK_T3_STATE)
  t3.exec(`CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, title TEXT, created_at TEXT, archived_at TEXT, deleted_at TEXT, payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_messages (message_id TEXT, thread_id TEXT, run_id TEXT, role TEXT, created_at TEXT, updated_at TEXT, payload_json TEXT);
    INSERT INTO orchestration_v2_projection_threads VALUES ('chat:harbour', 'Harbour works', 'x', NULL, NULL, '{}')`)
  t3.close()
  vstack(["init", "--name", "Harbour", "--prefix", "HA"])
  await start(exe, ["serve", "--port", String(port)], { cwd: dir, env })
  chrome = await launch("chrome")
  assert(chrome, "Chrome is on this machine")
  const page = await visit("dark", {})
  await chrome.send("Browser.grantPermissions", { browserContextId: page.context, origin: `http://localhost:${port}`, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] })

  await shows(page, "No chat coordinates this project yet")
  same(await control(page, ASK), null, "nobody can be asked")
  await hit(page, "Copy the request")
  assert((await page.evaluate("navigator.clipboard.readText()")).includes("Do not start or change anything."), "the request is in the clipboard")
  await picture("1-no-coordinator", "No chat coordinates this project yet")
  console.log("ok   without a coordinator it says how to have one, and the request can be copied")

  vstack(["coordinate"], { thread: "chat:harbour" })
  await page.evaluate("location.reload()")
  await shows(page, "Does this need an update?")
  await picture("2-ask", "Does this need an update?")
  await picture("3-comment", "Does this need an update?", write)
  same(got(), [], "nothing is sent before the person says so")
  await hit(page, ASK)
  await page.call("Input.insertText", { text: WORDS.split("\n")[0] })
  await page.key("Enter", { vk: 13, text: "\r" })
  await page.call("Input.insertText", { text: WORDS.split("\n")[1] })
  await hit(page, "Send it")
  await shows(page, "Sent ")
  const [sent, ...more] = got()
  same([sent.args, more.length], [["thread", "send", "--json", "chat:harbour", "-"], 0], "one message, to the chat that coordinates")
  for (const part of ["How it starts of HA", `What they say of it:\n${WORDS}\n`, "`vstack guide setup`", "`vstack try setup --propose -`", "Never accept it"]) assert(sent.text.includes(part), `the message says ${part}`, sent.text)
  const { last } = await told()
  same([last.state, last.chat.title, Math.abs(Date.now() - Date.parse(last.at)) < 60_000], ["sent", "Harbour works", true], "what is kept of it")
  await page.evaluate("location.reload()")
  await shows(page, "Sent ")
  await picture("4-sent", "Sent ")
  console.log("ok   the coordinator gets one message with the comment, and the page says when, also after it is read again")

  writeFileSync(join(inbox, "closed"), "")
  await hit(page, ASK)
  await hit(page, "Send it")
  await shows(page, "It has not arrived yet")
  same([got().length, await control(page, ASK)], [1, null], "it is not asked twice while it is on its way")
  await picture("5-not-arrived", "It has not arrived yet")
  rmSync(join(inbox, "closed"))
  await hit(page, "Send the request again")
  await shows(page, "Sent ")
  same([got().length, got()[1].text.includes("What they say of it")], [2, false], "it arrives once, and says no comment")
  console.log("ok   with T3 Code closed it says so, and it arrives when it is back")

  // What the chat was asked to do reaches the same page, and accepts nothing.
  vstack(["try", "setup", "--propose", "-"], { thread: "chat:harbour", input: "try:\n  parts:\n  - {name: web, kind: web, folder: apps/site, command: npm run dev}\n" })
  await page.evaluate("location.reload()")
  await shows(page, "Accept it")
  assert(!existsSync(join(home, "projects/HA.accepted.json")), "nothing was accepted")
  await picture("6-proposed", "Accept it")
  same(page.errors, [], "errors on the page")
  console.log("ok   what it proposes waits over the request, for the person")
} catch (error) {
  console.log(`FAIL ${error.stack.split("\n").slice(0, 6).join("\n")}`)
  process.exitCode = 1
} finally {
  await chrome?.close()
  await stopAll()
  for (const folder of [dir, tailscale.dir]) {
    for (let i = 0; i < 40 && existsSync(folder); i++) {
      try { rmSync(folder, { recursive: true, force: true }) } catch { await sleep(250) }
    }
    if (existsSync(folder)) console.log(`left: ${folder}`)
  }
}
