// node --no-warnings src/web/check/ideas-send.mjs VSTACK_EXE [--only WORD] [--shots FOLDER] : an idea goes to the Meta Thread of its project.
// The real program with a home of its own for each case and a T3 Code that is only a script: it can be closed, take the message and
// then not answer, or be slow while the board ends. What arrived is what its chat has. The longest case waits for more than a minute.
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { start, stop, stopAll } from "../../board/fixtures/servers.mjs"
import { until } from "./browser.mjs"
import { freePort } from "./harbour.mjs"
import { assert, hit as press, option, runCases, same, seen } from "./person.mjs"

const exe = resolve(process.argv[2]), dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-send-"))), shots = option("--shots")
const PHONE = { width: 390, height: 844, touch: true }, SAVE = { vk: 13, modifiers: 2 }, CHAT = "chat:harbour", SEND = "Send to a thread…"
const shows = (page, words, ms = 9000) => until(`"${words}" to show`, () => seen(page, words), ms)
const control = (page, name) => page.evaluate(`(() => { const own = document.querySelector(${JSON.stringify(`[aria-label=${JSON.stringify(name)}]`)})?.getBoundingClientRect(); return own ? { x: own.left + own.width / 2, y: own.top + own.height / 2 } : null })()`)
const hit = async (page, name) => {
  const { x, y } = await until(`"${name}" to be there`, () => control(page, name), 9000)
  await page.click(x, y)
  await page.settle(250)
}

/** Opens one of the list, whose name goes on with how it is. */
const row = (page, text) => press(page, text, 9000)

/** `t3 thread send --json <thread> -`: `closed`, `lost` (it takes the message and its answer never comes) and `slow` are files beside it. */
const T3 = `import { appendFileSync, existsSync, readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
const at = (name) => new URL(name, import.meta.url)
if (existsSync(at("closed"))) { console.error("No running T3 Code server uses C:/harbour/t3."); process.exit(1) }
const text = readFileSync(0, "utf8"), chat = process.argv[5], db = new DatabaseSync(at("statev2.sqlite"), { timeout: 5000 }), id = "m" + Date.now()
db.prepare("INSERT INTO orchestration_v2_projection_messages VALUES (?, ?, 'r1', 'user', ?, ?, ?)").run(id, chat, new Date().toISOString(), new Date().toISOString(), JSON.stringify({ createdBy: "user", text }))
db.close()
appendFileSync(at("asked"), process.argv.slice(2).join(" ") + "\\n")
if (existsSync(at("slow"))) await new Promise((done) => setTimeout(done, 20000))
if (existsSync(at("lost"))) { console.error("fetch failed"); process.exit(1) }
console.log(JSON.stringify({ threadId: chat, messageId: id, delivery: "started", runId: "r1" }))
`
let made = 0
const site = async () => {
  const root = join(dir, `${++made}`), home = join(root, "home"), app = join(root, "tide"), t3 = join(root, "t3")
  for (const folder of [home, app, t3]) mkdirSync(folder, { recursive: true })
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: app })
  writeFileSync(join(t3, "t3.mjs"), T3)
  writeFileSync(join(t3, "t3.cmd"), `@"${process.execPath}" --no-warnings "%~dp0t3.mjs" %*\r\n`)
  const state = join(t3, "statev2.sqlite"), db = new DatabaseSync(state)
  db.exec(`CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, title TEXT, created_at TEXT, archived_at TEXT, deleted_at TEXT, payload_json TEXT);
    CREATE TABLE orchestration_v2_projection_messages (message_id TEXT, thread_id TEXT, run_id TEXT, role TEXT, created_at TEXT, updated_at TEXT, payload_json TEXT);
    INSERT INTO orchestration_v2_projection_threads VALUES ('${CHAT}', 'Harbour works', 'x', NULL, NULL, '{}')`)
  db.close()
  writeFileSync(join(t3, "environment-id"), "11111111-2222-4333-8444-555555555555")
  const env = { ...process.env, VSTACK_HOME: home, NF_HOME: join(root, "nf"), LOCALAPPDATA: join(root, "local"), USERPROFILE: join(root, "nobody"), HOME: join(root, "nobody"), VSTACK_T3_STATE: state, VSTACK_T3_CLI: join(t3, "t3.cmd"), NF_T3_STATE: join(root, "none"), VSTACK_PI_SESSIONS: join(root, "pi"), NF_PI_SESSIONS: join(root, "pi"), VSTACK_OFFLINE: "1" }
  const vstack = (args, { chat, input } = {}) => {
    const ran = spawnSync(exe, args, { cwd: app, encoding: "utf8", input, env: chat ? { ...env, T3CODE_THREAD_ID: chat } : env })
    assert(ran.status === 0, `vstack ${args.join(" ")}`, ran.stderr)
    return ran.stdout
  }
  const read = (file, sql) => { const own = new DatabaseSync(file, { readOnly: true, timeout: 5000 }); try { return own.prepare(sql).all().map((row) => ({ ...row })) } finally { own.close() } }
  vstack(["init", "--name", "Tidewater", "--prefix", "TDW"])
  vstack(["coordinate"], { chat: CHAT })
  const port = await freePort(), up = () => start(exe, ["serve", "--port", String(port)], { cwd: app, env })
  await up()
  const own = {
    vstack, up, down: () => stop(port), rows: (sql) => read(join(home, "veinstack.db"), sql),
    /** What the chat has got. */
    got: () => read(state, "SELECT thread_id, payload_json FROM orchestration_v2_projection_messages ORDER BY created_at").map((row) => ({ chat: row.thread_id, text: JSON.parse(row.payload_json).text })),
    asked: () => (readdirSync(t3).includes("asked") ? readFileSync(join(t3, "asked"), "utf8").trim().split("\n") : []),
    is: (name, on) => (on ? writeFileSync(join(t3, name), "") : rmSync(join(t3, name), { force: true })),
    message: () => own.rows("SELECT m.state, m.tries, m.error_kind FROM ideas i JOIN coordinator_messages m ON m.id = i.message_id")[0] ?? null,
  }
  return { url: `http://127.0.0.1:${port}/`, extra: [own] }
}

const ideas = async (open, options = {}) => {
  const page = await open({ query: "?view=ideas", ...options })
  await until("the page", () => control(page, "New idea"), 9000)
  return page
}
/** Writes one and gives it to Tidewater. */
const note = async (page, own, text, phone) => {
  await hit(page, "New idea")
  await page.call("Input.insertText", { text })
  await page.settle(150)
  await page.key("Enter", SAVE)
  await until("it to be kept", () => own.rows("SELECT text FROM ideas").some((row) => row.text === text), 9000)
  await page.settle(300)
  if (phone) await hit(page, text)
}
const choose = async (page) => {
  await hit(page, "Project: Choose a project")
  await hit(page, "Tidewater")
  await shows(page, "The Meta Thread of Tidewater")
}
const arrives = (own, ms) => until("it to be noted as sent", () => own.message()?.state === "sent", ms)

await runCases({
  "it arrives once with two presses, and Sent opens the chat and shows its tasks": async (open, own, shot) => {
    const page = await ideas(open)
    await note(page, own, "Swap berths for a weekend")
    await hit(page, SEND)
    await choose(page)
    await hit(page, "Add something for the agent (optional)")
    await page.call("Input.insertText", { text: "Before summer" })
    await page.settle(200)
    await shot(page, "send-dialog")
    same(own.got(), [], "nothing goes before the person says so")
    const { x, y } = await control(page, "Send")
    await Promise.all([page.click(x, y), page.click(x, y)])
    await shows(page, "Sent today")
    const [sent, ...more] = own.got()
    same([sent.chat, more.length, own.asked()], [CHAT, 0, [`thread send --json ${CHAT} -`]], "one message, to the chat that coordinates")
    for (const part of ["Word for word:\n\nSwap berths for a weekend\n", "What they add:\n\nBefore summer\n", "Talk it over with them before you make any task"]) assert(sent.text.includes(part), `the message says ${part}`, sent.text)
    await shows(page, "No task has come of it yet.")
    await until("the chat to open", () => control(page, "Open the chat in T3 Code"), 9000)
    await shot(page, "sent-without-task")
    // The chat does what the message says.
    const id = /--idea (\S+)/.exec(sent.text)[1]
    const lost = own.rows("SELECT id FROM ideas")[0].id
    same(id, lost, "it names the idea")
    own.vstack(["task", "add", "--title", "Change of berth", "--goal", "A berth can be changed", "--acceptance", "It is changed", "--idea", id], { chat: CHAT })
    await shows(page, "TDW-001 · To do", 20_000)
    await shows(page, "Change of berth")
    own.vstack(["task", "set", "TDW-001", "--status", "working"], { chat: CHAT })
    await shows(page, "TDW-001 · Working", 20_000)
    await shot(page, "sent-with-task")
    // Another window still shows it as it was: it cannot send it again.
    const at = await page.evaluate("location.origin"), token = /"token":"([^"]+)"/.exec(await (await fetch(at)).text())[1]
    const late = await fetch(`${at}/api/ideas/send`, { method: "POST", headers: { origin: at, "x-vstack-board-token": token, "content-type": "application/json" }, body: JSON.stringify({ id, project: "TDW" }) })
    same(late.status, 409, "it is refused")
    same(own.got().length, 1, "still one")
    await hit(page, "Open TDW-001, Working")
    await shows(page, "Goal: A berth can be changed")
  },
  "taken by the chat without an answer, it is not sent twice": async (open, own) => {
    own.is("lost", true)
    const page = await ideas(open)
    await note(page, own, "A radio for the harbour")
    await hit(page, SEND)
    await choose(page)
    await hit(page, "Send")
    await until("the try", () => own.asked().length === 1, 9000)
    own.is("lost", false)
    await until("it to be known as sent", async () => { if (own.message()?.state === "failed" && await control(page, "Try now")) await hit(page, "Try now"); return own.message()?.state === "sent" }, 40_000)
    await shows(page, "Sent today", 15_000)
    same([own.got().length, own.asked().length], [1, 1], "once in the chat")
  },
  "with the board ended half way it is not sent twice": async (open, own) => {
    own.is("slow", true)
    const page = await ideas(open)
    await note(page, own, "Print the season tickets")
    await hit(page, SEND)
    await choose(page)
    await hit(page, "Send")
    await until("the chat to have it", () => own.got().length === 1, 9000)
    same(own.message().state, "sending", "nobody knows yet")
    await own.down()
    own.is("slow", false)
    await own.up()
    await arrives(own, 110_000)
    same([own.got().length, own.asked().length], [1, 1], "once in the chat")
    const later = await ideas(open)
    await hit(later, "Sent")
    await shows(later, "Sent today")
  },
  "with T3 Code closed it waits and goes by itself when it opens": async (open, own, shot) => {
    own.is("closed", true)
    const page = await ideas(open)
    await note(page, own, "Rent by the hour")
    await hit(page, SEND)
    await choose(page)
    await hit(page, "Send")
    await shows(page, "T3 Code is not open")
    await shows(page, "Waits for T3 Code")
    await shot(page, "waiting")
    same(own.got(), [], "nothing arrived")
    own.is("closed", false)
    await arrives(own, 60_000)
    await shows(page, "Sent today", 15_000)
    same(own.got().length, 1, "once in the chat")
  },
  "one that waits can be taken back, and does not go later": async (open, own, shot) => {
    own.is("closed", true)
    const page = await ideas(open, PHONE)
    await note(page, own, "Swap berths", true)
    await shot(page, "phone-open")
    await hit(page, SEND)
    await choose(page)
    await shot(page, "phone-dialog")
    await hit(page, "Send")
    await shows(page, "Waits for T3 Code")
    await row(page, "Swap berths")
    await shows(page, "T3 Code is not open")
    await shot(page, "phone-waiting")
    await hit(page, "Don't send it")
    await until("it to be open again", () => own.rows("SELECT id FROM ideas WHERE message_id IS NULL").length === 1, 9000)
    same(own.rows("SELECT id FROM coordinator_messages"), [], "nothing is left to send")
    own.is("closed", false)
    await page.settle(shots ? 500 : 33_000)
    same([own.got(), own.asked()], [[], []], "it did not go")
    await hit(page, "Open")
    await hit(page, "Swap berths")
    await hit(page, SEND)
    await choose(page)
    await hit(page, "Send")
    await arrives(own, 9000)
    await row(page, "Swap berths")
    await shows(page, "No task has come of it yet.")
    await shot(page, "phone-sent")
    same(own.got().length, 1, "once in the chat")
  },
}, site).finally(async () => { await stopAll(); rmSync(dir, { recursive: true, force: true }) })
