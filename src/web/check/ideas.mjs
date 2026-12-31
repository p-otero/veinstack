// node --no-warnings src/web/check/ideas.mjs VSTACK_EXE [--only WORD] [--shots FOLDER] : the ideas a person writes, with the real program,
// an invented project and a home of its own for each case: on the computer and on a phone, with the server started again in between.
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { start, stop, stopAll } from "../../board/fixtures/servers.mjs"
import { until } from "./browser.mjs"
import { freePort } from "./harbour.mjs"
import { assert, runCases, same, seen } from "./person.mjs"

const exe = resolve(process.argv[2]), dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-ideas-")))
const PHONE = { width: 390, height: 844, touch: true }, ENTER = { vk: 13, text: "\r" }, SAVE = { vk: 13, modifiers: 2 }
const MARKED = "# Tide alerts\n\nA buzz *one hour* before the gate closes.\n\n- on the phone\n- not at night"
const write = async (page, text) => { await page.call("Input.insertText", { text }); await page.settle(150) }
const shows = (page, words) => until(`"${words}" to show`, () => seen(page, words), 9000)
/** Where the control called just that is, or null: "Idea" is not "Ideas". */
const control = (page, name) => page.evaluate(`(() => { const own = document.querySelector('[aria-label=${JSON.stringify(name)}]')?.getBoundingClientRect(); return own ? { x: own.left + own.width / 2, y: own.top + own.height / 2 } : null })()`)
const named = (page, name) => until(`"${name}" to be there`, () => control(page, name), 9000)

const hit = async (page, name) => {
  const { x, y } = await named(page, name)
  await page.click(x, y)
  await page.settle(250)
}

let made = 0
/** A home with the project Tidewater, and its server. */
const site = async () => {
  const root = join(dir, `${++made}`), home = join(root, "home"), app = join(root, "tide")
  mkdirSync(home, { recursive: true }); mkdirSync(app)
  execFileSync("git", ["init", "-q", "-b", "main"], { cwd: app })
  const env = { ...process.env, VSTACK_HOME: home, NF_HOME: join(root, "nf"), LOCALAPPDATA: join(root, "local"), USERPROFILE: join(root, "nobody"), HOME: join(root, "nobody"), VSTACK_T3_STATE: join(root, "none.sqlite"), VSTACK_T3_CLI: join(root, "no-t3.exe"), NF_T3_STATE: join(root, "none"), VSTACK_PI_SESSIONS: join(root, "pi"), NF_PI_SESSIONS: join(root, "pi"), VSTACK_OFFLINE: "1" }
  const vstack = (...args) => {
    const ran = spawnSync(exe, args, { cwd: app, encoding: "utf8", env })
    assert(ran.status === 0, `vstack ${args.join(" ")}`, ran.stderr)
    return ran.stdout
  }
  const rows = (sql) => { const db = new DatabaseSync(join(home, "veinstack.db"), { readOnly: true }); try { return db.prepare(sql).all().map((own) => ({ ...own })) } finally { db.close() } }
  vstack("init", "--name", "Tidewater", "--prefix", "TDW")
  const port = await freePort(), up = () => start(exe, ["serve", "--port", String(port)], { cwd: app, env })
  await up()
  const url = `http://127.0.0.1:${port}/`
  return { url, extra: [{ vstack, rows, again: async () => { await stop(port); await up() } }] }
}

const texts = (own) => own.rows("SELECT text FROM ideas ORDER BY created_at DESC, rowid DESC").map(({ text }) => text)
const ideas = async (open, options = {}) => {
  const page = await open({ query: "?view=ideas", ...options })
  await named(page, "New idea")
  return page
}
/** Writes one in the box of new ones and saves it. */
const note = async (page, own, text) => {
  await hit(page, "New idea")
  await write(page, text)
  await page.key("Enter", SAVE)
  await until(`"${text}" to be kept`, () => texts(own).includes(text), 9000)
  await page.settle(300)
}

await runCases({
  "an idea with nothing else is there after a restart, and on the phone": async (open, own, shot) => {
    const page = await ideas(open)
    await shows(page, "Nothing here yet")
    await note(page, own, "One sign-in for the three programs?")
    same(own.rows("SELECT project_id, archived_at FROM ideas"), [{ project_id: null, archived_at: null }], "it has no project")
    same(own.rows("SELECT * FROM idea_tags"), [], "it has no tags")
    await own.again()
    const later = await ideas(open)
    await shows(later, "One sign-in for the three programs?")
    await shot(later, "ideas-after-restart")
    const phone = await ideas(open, PHONE)
    await shows(phone, "One sign-in for the three programs?")
    await note(phone, own, "From the phone")
    await shot(phone, "ideas-phone")
    for (const hidden of [true, false]) await later.evaluate(`Object.defineProperty(document, 'hidden', { value: ${hidden}, configurable: true }); document.dispatchEvent(new Event('visibilitychange'))`)
    await shows(later, "From the phone")
  },
  "a short note is changed where it is read, and one with Markdown is composed": async (open, own, shot) => {
    const page = await ideas(open)
    await note(page, own, "Swap berths")
    assert(!(await control(page, "Edit")), "a short note has no Edit")
    await hit(page, "Idea")
    await page.key("End", { vk: 35, modifiers: 2 })
    await write(page, " for a weekend")
    await until("it to save itself", () => texts(own)[0] === "Swap berths for a weekend", 5000)
    await note(page, own, MARKED)
    await named(page, "Edit")
    await shows(page, "Tide alerts")
    assert(!(await seen(page, "# Tide alerts")) && !(await seen(page, "- on the phone")), "its marks are not in view")
    await shot(page, "ideas-composed")
    await hit(page, "Edit")
    await page.key("End", { vk: 35, modifiers: 2 })
    await write(page, " or on Sundays")
    await hit(page, "Stop editing")
    await until("the change", () => texts(own)[0] === `${MARKED} or on Sundays`, 5000)
    await shows(page, "not at night or on Sundays")
  },
  "it takes a project and tags, is found, archived and deleted": async (open, own, shot) => {
    const page = await ideas(open)
    await note(page, own, "Print the season tickets")
    await note(page, own, "A radio for the harbour")
    await hit(page, "Add a tag")
    await write(page, "Harbour Radio")
    await page.key("Enter", ENTER)
    await until("the tag", () => own.rows("SELECT tag FROM idea_tags")[0]?.tag === "harbour-radio", 5000)
    await hit(page, "Project: No project")
    await hit(page, "Tidewater")
    await until("the project", () => own.rows("SELECT p.prefix FROM ideas i JOIN projects p ON p.id = i.project_id")[0]?.prefix === "TDW", 5000)
    await shot(page, "ideas-labelled")
    await hit(page, "Find an idea")
    await write(page, "radio")
    await until("the other to leave", async () => !(await seen(page, "Print the season tickets")), 5000)
    await hit(page, "Archive")
    await until("it to be archived", () => own.rows("SELECT id FROM ideas WHERE archived_at IS NOT NULL").length === 1, 5000)
    await hit(page, "Archived")
    await hit(page, "More")
    await hit(page, "Delete…")
    await shows(page, "Delete this idea?")
    await shot(page, "ideas-delete")
    await hit(page, "Delete")
    await until("it to be gone", () => texts(own).join() === "Print the season tickets", 5000)
    same(own.rows("SELECT * FROM idea_tags"), [], "its tags went with it")
  },
  "a project with ideas can be removed, and they stay without one": async (open, own) => {
    const page = await ideas(open)
    await note(page, own, "Rent by the hour")
    await hit(page, "Project: No project")
    await hit(page, "Tidewater")
    await until("the project", () => own.rows("SELECT project_id FROM ideas")[0].project_id !== null, 5000)
    own.vstack("project", "remove", "TDW")
    same(own.rows("SELECT text, project_id FROM ideas"), [{ text: "Rent by the hour", project_id: null }], "the idea")
    const later = await ideas(open)
    await shows(later, "Rent by the hour")
    await named(later, "Project: No project")
  },
  "words changed in two places at once are not lost": async (open, own, shot) => {
    const one = await ideas(open)
    await note(one, own, "Swap berths")
    const two = await ideas(open)
    await shows(two, "Swap berths")
    for (const [page, more] of [[one, " by day"], [two, " by week"]]) {
      await hit(page, "Idea")
      await page.key("End", { vk: 35, modifiers: 2 })
      await write(page, more)
      if (page === one) await until("the first", () => texts(own)[0] === "Swap berths by day", 5000)
    }
    await shows(two, "Changed in another place")
    same(texts(own), ["Swap berths by day"], "the first stays until the person says")
    await shot(two, "ideas-clash")
    await hit(two, "Keep mine")
    await until("the second", () => texts(own)[0] === "Swap berths by week", 5000)
  },
}, site).finally(async () => { await stopAll(); rmSync(dir, { recursive: true, force: true }) })
