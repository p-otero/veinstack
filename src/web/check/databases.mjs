// node --no-warnings src/web/check/databases.mjs VSTACK_EXE [--postgres ADDRESS] [--mysql ADDRESS] [--only sqlite|postgres|docker|mysql] [--part command|start] : where the migrations of a branch run, against the real
// program and with an invented harbour, a fake Tailscale and a home and ports of its own: once with a command that migrates, and once with
// a backend that migrates by itself when it starts. Always with SQLite; with Postgres too when
// ADDRESS is one of its servers, whose role may create databases, and its programs are on PATH: once with them, and once as if they were
// only in a container of Docker, which is a fake one. It makes and deletes the database `tidewater`.
// With MySQL or MariaDB when ADDRESS is one of its servers and its programs are on PATH: there an agent proposes the commands that make,
// copy and delete databases, and the shared one has a strange name.
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs"
import { request } from "node:http"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { delimiter, dirname, join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { fakeTailscale, OWNER_LOGIN, TAILNET_HOST } from "./fake-tailscale.ts"
import { buildFakeDocker } from "../../board/fixtures/data-home.mjs"
import { start, stopAll } from "../../board/fixtures/servers.mjs"
import { launch, sleep, until } from "./browser.mjs"
import { assert, helpers, hit, option, press, same, seen } from "./person.mjs"

const exe = resolve(process.argv[2]), shots = option("--shots"), server = option("--postgres"), mysqlServer = option("--mysql")
if (shots) mkdirSync(shots, { recursive: true })

/** One module that asks either engine, so that the app and its migrations are the same with both. */
const DB = `import { execFileSync, spawn } from "node:child_process"
const url = process.env.DATABASE_URL
const file = url.startsWith("file:") ? url.slice(5) : null
const { DatabaseSync } = file ? await import("node:sqlite") : {}
export const name = file ?? new URL(url).pathname.slice(1)
export const ask = (sql) => {
  if (!file) return execFileSync(process.env.HARBOUR_PSQL, ["-X", "-A", "-t", "-q", "-1", "-v", "ON_ERROR_STOP=1", "-d", url, "-c", sql], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).split(/\\r?\\n/).filter(Boolean)
  const db = new DatabaseSync(file)
  try { return /^select/i.test(sql) ? db.prepare(sql).all().map((row) => Object.values(row).join("|")) : db.exec(sql) ?? [] } finally { db.close() }
}
/** As a real app, it stays connected while it runs. */
export const stay = () => file ? new DatabaseSync(file) : spawn(process.env.HARBOUR_PSQL, ["-X", "-q", "-d", url], { stdio: ["pipe", "ignore", "ignore"] })
`
const MIGRATE = `import { readdirSync, readFileSync } from "node:fs"
import { ask } from "./db.mjs"
ask("CREATE TABLE IF NOT EXISTS migrated (name text)")
const done = ask("SELECT name FROM migrated")
for (const name of readdirSync("changes").filter((name) => name.endsWith(".sql")).sort()) {
  if (done.includes(name)) continue
  console.log("applying " + name)
  try { ask(readFileSync("changes/" + name, "utf8")) } catch (error) {
    if (error.code?.startsWith("ERR_")) console.error(error.message)
    process.exit(1)
  }
  ask("INSERT INTO migrated VALUES ('" + name + "')")
}
`
const SEED = `import { ask } from "./db.mjs"
ask("INSERT INTO berth (name) VALUES ('T1'), ('T2')")
console.log("2 berths for tests")
`
const APP = `import { createServer } from "node:http"
import { ask, name, stay } from "./db.mjs"
const held = stay()
createServer((request, response) => {
  response.setHeader("content-type", "application/json")
  const count = (what) => { try { return Number(ask("SELECT count(" + what + ") FROM berth")[0]) } catch { return null } }
  response.end(JSON.stringify({ name, berths: count("*"), layers: count("layer") }))
}).listen(process.env.PORT, "127.0.0.1", () => console.log("Harbour ready"))
`
const HARBOUR = {
  ".gitignore": "node_modules\n.env\n*.db\n*.db-*\n",
  "package.json": JSON.stringify({ name: "tidewater", private: true, type: "module", scripts: { dev: "node app.mjs", "db:migrate": "node --env-file-if-exists=.env migrate.mjs", "db:seed": "node --env-file-if-exists=.env seed.mjs" } }),
  "changes/0013_berths.sql": "CREATE TABLE berth (name text)",
  "db.mjs": DB, "migrate.mjs": MIGRATE, "seed.mjs": SEED, "app.mjs": APP,
}
const CARD = `    variable: DATABASE_URL
    migrations: [changes]
    migrate: npm run db:migrate
    seed: npm run db:seed
`
const LAYERS = { "changes/0014_berth_layers.sql": "ALTER TABLE berth ADD COLUMN layer text", "changes/0015_layer_order.sql": "UPDATE berth SET layer = 'pontoon'" }
const TASKS = [
  ["TDW-001", "Harbour map with berth layers", "The map tells free, taken and closed berths apart. Press a free one to book it.", "feat/harbour-map-layers", LAYERS],
  ["TDW-002", "Hold a berth for late arrivals", "Whoever arrives late keeps the berth until midnight.", "feat/late-arrivals", { "late.txt": "late\n" }],
  ["TDW-003", "Waiting list for full weekends", "Whoever finds no berth joins a list and gets a message when one is free.", "feat/waiting-list", { "changes/0014_waiting.sql": "ALTER TABLE berth ADD COLUMN waiting int" }],
]

/** A backend that migrates by itself each time it starts, unless a variable says no. With Postgres its user and password are apart from
 *  its address, which is the one of another language. */
const BACKEND = {
  ".gitignore": HARBOUR[".gitignore"],
  "package.json": JSON.stringify({ name: "tidewater", private: true, type: "module" }),
  "changes/0013_berths.sql": HARBOUR["changes/0013_berths.sql"],
  "db.mjs": `const { HARBOUR_ADDRESS: whole, HARBOUR_USER: user, HARBOUR_PASSWORD: password } = process.env
if (whole.startsWith("jdbc:")) {
  const url = new URL(whole.slice(5))
  url.username = encodeURIComponent(user)
  url.password = encodeURIComponent(password)
  process.env.DATABASE_URL = url.href
} else process.env.DATABASE_URL = whole
${DB.replace("import {", 'const {').replace('} from "node:child_process"', '} = await import("node:child_process")')}`,
  "migrate.mjs": MIGRATE, "seed.mjs": SEED,
  "app.mjs": `if (process.env.HARBOUR_MIGRATE !== "off") await import("./migrate.mjs")\n${APP.replace(/^import (.*) from (.*)$/gm, "const $1 = await import($2)")}`,
}
const backendCard = (engine) => `    variable: HARBOUR_ADDRESS
${engine === "Postgres" ? "    variables: { user: HARBOUR_USER, password: HARBOUR_PASSWORD }\n" : ""}    migratesOnStart: web
    withoutMigrating: { HARBOUR_MIGRATE: "off" }
    seed: node --env-file-if-exists=.env seed.mjs
`
const backendValues = ({ engine, url }) => {
  if (engine !== "Postgres") return `HARBOUR_ADDRESS=${url}\n`
  const { host, pathname, username, password } = new URL(url)
  return `HARBOUR_ADDRESS=jdbc:postgresql://${host}${pathname}\nHARBOUR_USER=${decodeURIComponent(username)}\nHARBOUR_PASSWORD=${decodeURIComponent(password)}\n`
}

/** The same app over MySQL, with each thing of its address in a variable. */
const MYSQL_DB = `import { execFileSync, spawn } from "node:child_process"
const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME } = process.env
export const name = DB_NAME
const reach = ["-h", DB_HOST, "-P", DB_PORT, "-u", DB_USER, "-D", DB_NAME], env = { ...process.env, MYSQL_PWD: DB_PASSWORD }
export const ask = (sql) => execFileSync("mysql", [...reach, "-N", "-B", "-e", sql], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).split(/\\r?\\n/).filter(Boolean)
export const stay = () => spawn("mysql", reach, { env, stdio: ["pipe", "ignore", "ignore"] })
`
const MYSQL_REACH = "-h %DB_HOST% -P %DB_PORT% -u %DB_USER%", MYSQL_PASSWORD = 'set "MYSQL_PWD=%DB_PASSWORD%"&& ', MYSQL_DUMP = '"%TEMP%\\{database}.sql"'
const MYSQL_CARD = {
  engine: "mysql", variables: { host: "DB_HOST", port: "DB_PORT", user: "DB_USER", password: "DB_PASSWORD", name: "DB_NAME" },
  migrations: ["changes"], migrate: "npm run db:migrate", seed: "npm run db:seed",
  create: `${MYSQL_PASSWORD}mysql ${MYSQL_REACH} -e "CREATE DATABASE {database}"`,
  copy: `${MYSQL_PASSWORD}mysqldump ${MYSQL_REACH} --single-transaction --routines --no-tablespaces --result-file=${MYSQL_DUMP} "%DB_NAME%"&& mysql ${MYSQL_REACH} {database} < ${MYSQL_DUMP}&& del ${MYSQL_DUMP}`,
  drop: `${MYSQL_PASSWORD}mysql ${MYSQL_REACH} -e "DROP DATABASE {database}"`,
}

const put = (root, files) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
}
const freePort = () => new Promise((done) => {
  const probe = createServer().listen(0, "127.0.0.1", () => {
    const { port } = probe.address()
    probe.close(() => done(port))
  })
})

/** The shared database of an engine and how to look at any other of it. */
const programs = () => process.env.PATH.split(delimiter).find((folder) => existsSync(join(folder, "pg_dump.exe")))
const postgres = () => {
  const own = new URL(server)
  const at = (name) => { const url = new URL(own); url.pathname = `/${name}`; return url.href }
  const ask = (name, sql) => execFileSync("psql", ["-X", "-A", "-t", "-q", "-v", "ON_ERROR_STOP=1", "-d", at(name), "-c", sql], { encoding: "utf8" }).trim()
  const names = () => ask(own.pathname.slice(1), "SELECT datname FROM pg_database WHERE datname LIKE 'tidewater%' ORDER BY 1").split(/\r?\n/).filter(Boolean)
  assert(names().length === 0, "a database of this check is there already, and it deletes none it did not make", names())
  const drop = () => { for (const name of names()) ask(own.pathname.slice(1), `DROP DATABASE "${name}" WITH (FORCE)`) }
  return {
    engine: "Postgres", secret: decodeURIComponent(own.password), shared: "tidewater", url: at("tidewater"), names, close: drop,
    make: () => { ask(own.pathname.slice(1), "CREATE DATABASE tidewater"); ask("tidewater", "CREATE TABLE berth (name text); INSERT INTO berth VALUES ('A1'), ('A2'), ('A3'); CREATE TABLE migrated (name text); INSERT INTO migrated VALUES ('0013_berths.sql')") },
    has: (column) => ask("tidewater", `SELECT count(*) FROM information_schema.columns WHERE table_name = 'berth' AND column_name = '${column}'`) === "1",
  }
}
const mysql = () => {
  const { hostname, port, username, password } = new URL(mysqlServer), secret = decodeURIComponent(password), shared = "tide-water & sons 50%"
  const ask = (sql) => execFileSync("mysql", ["-h", hostname, "-P", port, "-u", username, "-N", "-B", "-e", sql], { env: { ...process.env, MYSQL_PWD: secret }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim().split(/\r?\n/).filter(Boolean)
  const names = () => ask("SELECT schema_name FROM information_schema.schemata WHERE schema_name LIKE 'tide%' ORDER BY 1")
  assert(names().length === 0, "a database of this check is there already, and it deletes none it did not make", names())
  return {
    engine: "MySQL", secret, shared, names, ask, url: "", values: { DB_HOST: hostname, DB_PORT: port, DB_USER: username, DB_PASSWORD: secret, DB_NAME: shared },
    close: () => { for (const name of names()) ask(`DROP DATABASE \`${name}\``) },
    make: () => ask(`CREATE DATABASE \`${shared}\`; USE \`${shared}\`; CREATE TABLE berth (name text); INSERT INTO berth VALUES ('A1'), ('A2'), ('A3'); CREATE TABLE migrated (name text); INSERT INTO migrated VALUES ('0013_berths.sql'); CREATE DATABASE tide_of_others`),
    has: (column) => ask(`SELECT count(*) FROM information_schema.columns WHERE table_schema = '${shared}' AND table_name = 'berth' AND column_name = '${column}'`)[0] === "1",
  }
}
const sqlite = (shop) => {
  const file = join(shop, "harbour.db")
  const open = (sql) => { const db = new DatabaseSync(file); try { return sql(db) } finally { db.close() } }
  return {
    engine: "SQLite", secret: null, shared: "harbour.db", url: "file:./harbour.db", names: () => null, close: () => {},
    make: () => open((db) => db.exec("CREATE TABLE berth (name text); INSERT INTO berth VALUES ('A1'), ('A2'), ('A3'); CREATE TABLE migrated (name text); INSERT INTO migrated VALUES ('0013_berths.sql')")),
    has: (column) => open((db) => db.prepare("PRAGMA table_info(berth)").all().some((own) => own.name === column)),
  }
}

const walk = async (engineOf, story, inDocker = false) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "vstack-db-"))), tailscale = fakeTailscale(), port = await freePort()
  const home = join(dir, "home"), shop = join(dir, "tidewater"), tree = (key) => join(dir, "wt", key.toLowerCase())
  put(dir, { "home/config.yaml": "serve:\n  autoStart: false\n", "local/.keep": "", "pi/.keep": "", "bin/gh.cmd": "@exit /b 1\r\n" })
  const env = {
    ...process.env, ...tailscale.env, VSTACK_HOME: home, LOCALAPPDATA: join(dir, "local"), VSTACK_T3_STATE: join(dir, "nobody.sqlite"), VSTACK_PI_SESSIONS: join(dir, "pi"),
    VSTACK_T3_CLI: join(dir, "bin/gh.cmd"), VSTACK_OFFLINE: "1", NPM_CONFIG_UPDATE_NOTIFIER: "false", PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH}`,
  }
  for (const name of ["PORT", "DATABASE_URL"]) delete env[name]
  if (programs()) env.HARBOUR_PSQL = join(programs(), "psql.exe")
  if (inDocker) {
    const shell = "C:/Program Files/Git/usr/bin/sh.exe"
    buildFakeDocker(join(dir, "bin"))
    Object.assign(env, { VSTACK_DOCKER_CLI: join(dir, "bin/docker.exe"), VSTACK_FAKE_DOCKER_PORT: new URL(server).port, VSTACK_FAKE_DOCKER_SHELL: shell, VSTACK_FAKE_DOCKER_PATH: `${dirname(shell)}${delimiter}${programs()}` })
    env.PATH = env.PATH.split(delimiter).filter((folder) => !existsSync(join(folder, "pg_dump.exe"))).join(delimiter)
  }
  const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Somebody", "-c", "user.email=somebody@example.test", ...args], { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
  const vstack = (cwd, args, input = "") => spawnSync(exe, args, { cwd, env, encoding: "utf8", input })
  const told = (cwd, args, input) => {
    const ran = vstack(cwd, [...args, "--json"], input)
    assert(ran.status === 0, `vstack ${args.join(" ")}`, ran.stderr)
    return JSON.parse(ran.stdout)
  }
  const far = `${TAILNET_HOST}:${port}`, said = []
  const seats = { here: { host: `localhost:${port}`, origin: `http://localhost:${port}` }, phone: { host: far, origin: `http://${far}`, "tailscale-user-login": OWNER_LOGIN } }
  let token = ""
  const send = (to, method, path, headers, body) => new Promise((done, failed) => {
    const sent = request({ host: "127.0.0.1", port: to, method, path, headers }, (response) => {
      const chunks = []
      response.on("data", (chunk) => chunks.push(chunk)).on("end", () => {
        const text = Buffer.concat(chunks).toString()
        said.push(text)
        done({ status: response.statusCode, text, json: /json/.test(response.headers["content-type"]) ? JSON.parse(text) : null })
      })
    })
    sent.on("error", failed).end(body)
  })
  const get = (path, seat = "here") => send(port, "GET", path, seats[seat])
  const post = (path, body, seat = "here") => send(port, "POST", path, { ...seats[seat], "x-vstack-board-token": token, "content-type": "application/json" }, JSON.stringify(body))
  const good = async (asked, what) => {
    const answer = await asked
    assert(answer.status === 200, what, [answer.status, answer.text])
    return answer.json
  }
  const view = (key) => good(get(`/api/tasks/${key}/try`), "the app")
  const starts = (key, body, seat) => good(post(`/api/tasks/${key}/try/start`, body, seat), `a start of ${key}`)
  const refused = async (key, body, code, seat) => same((await post(`/api/tasks/${key}/try/start`, body, seat)).json?.code, code, `${key} with ${JSON.stringify(body)}`)
  const stop = (key) => good(post(`/api/tasks/${key}/try/stop`, {}), "a stop")
  const answer = async (key, choice, more = {}) => ({ database: { choice, seen: (await view(key)).app.database.seen, fresh: false, far: null, ...more } })
  const settled = (key, state = "ready") => until(`${key} to be ${state}`, async () => {
    const { run } = await view(key)
    assert(!run || run.state === state || !["ready", "failed", "ended", "stopped"].includes(run.state), `${key} ended`, run)
    return run?.state === state && run
  }, 60_000)
  /** Starts it on the page, and waits for the new run: the one before, which ended, is still there for a moment. */
  const startOn = async (page, key, name) => {
    const before = (await view(key)).run?.run
    await hit(page, name)
    await until(`${key} to start again`, async () => (await view(key)).run?.run !== before, 20_000)
  }
  const app = async (key) => {
    const { url } = await settled(key), at = new URL(url)
    return (await send(Number(at.port), "GET", "/", { host: at.host })).json
  }
  const phoneOn = () => {
    put(home, { "serve/server.json": JSON.stringify({ port, pid: 0, version: "0.0.0" }) })
    return good(post("/api/phone/on", {}), "the way in from the phone")
  }
  const logOf = async (key) => (await good(get(`/api/tasks/${key}/try/log?from=0`), "the log")).lines.map((line) => line.text)

  let chrome = null
  const base = engineOf(shop), engine = inDocker ? `${base.engine} in Docker` : base.engine
  const ok = (what) => console.log(`ok   ${engine}: ${what}`)
  const wide = { width: 1440, height: 900, scale: 1 }, narrow = { width: 390, height: 844, scale: 2, touch: true }
  /** The page of a task, or that of the environments, in both sizes; a picture of each, light and dark, with `--shots`. */
  const pages = []
  const visit = async (key, tab = "try") => {
    for (const { page } of pages.splice(0)) await page.close()
    for (const [size, options] of [["desk", wide], ["phone", narrow]]) {
      pages.push({ size, page: await chrome.open(`http://localhost:${port}/?project=TDW${key ? `&task=${key}&tab=${tab}` : "&view=environments"}`, { ...options, before: helpers }) })
    }
    return pages[0].page
  }
  const shows = (page, words, ms = 9000) => until(`"${words}" to show`, () => seen(page, words), ms)
  const picture = async (name, words) => {
    for (const { size, page } of pages) {
      await shows(page, words)
      if (!shots || base.engine === "SQLite" || inDocker) continue
      for (const look of ["light", "dark"]) {
        await page.media({ "prefers-color-scheme": look })
        await page.settle(250)
        await page.shot(join(shots, `${size}-${name}-${look}.png`))
      }
      await page.media({})
    }
  }
  /** On both pages, so that the pictures say the same. */
  const pick = async (name) => { for (const { page } of pages) await hit(page, name) }

  try {
    put(shop, story.files)
    git(shop, "init", "-q", "-b", "main")
    git(shop, "add", "-A")
    git(shop, "commit", "-qm", "A harbour")
    base.make()
    put(shop, { ".env": story.values(base) })
    told(shop, ["init", "--name", "Tidewater", "--prefix", "TDW"])
    put(home, { "projects/TDW.yaml": "try:\n  parts:\n    - name: web\n      kind: web\n      folder: .\n      command: node --env-file-if-exists=.env app.mjs\n" + story.card(base.engine) })
    for (const [key, title, goal, branch, files] of story.tasks) {
      git(shop, "worktree", "add", "-q", "-b", branch, tree(key))
      put(tree(key), files)
      git(tree(key), "add", "-A")
      git(tree(key), "commit", "-qm", title)
      told(shop, ["task", "add", "--title", title, "--goal", goal, "--ui", "--acceptance", "Berths are easy to press on a phone", "--acceptance", "The legend follows the zoom level", "--authorization", "{}"])
      told(shop, ["attempt", "start", key, "--kind", "implementation", "--mechanism", "direct", "--provider", "codex", "--model", "some", "--override", "--reason", "a check"])
      told(shop, ["attempt", "update", `${key}-A1`, "--worktree", tree(key), "--branch", branch])
    }
    await story.act({ base, shop, home, tree, git, vstack, told, ok, get, post, good, view, starts, refused, stop, answer, settled, startOn, app, logOf, phoneOn, pages, visit, shows, picture, pick, serve: async () => {
      await start(exe, ["serve", "--port", String(port)], { cwd: dir, env })
      token = /"token":"([^"]+)"/.exec((await get("/")).text)[1]
      chrome = await launch("chrome")
      if (!chrome) throw Error("this check needs Chrome")
    } })
    for (const { page } of pages) same(page.errors, [], "errors of the page")
    if (base.secret) {
      assert(!said.some((text) => text.includes(base.secret)), "the password is in an answer", said.find((text) => text.includes(base.secret))?.slice(0, 300))
      const files = readdirSync(home, { recursive: true }).map((name) => join(home, name)).filter((name) => statSync(name).isFile())
      same(files.filter((name) => !name.replaceAll("\\", "/").includes("/environments/") && readFileSync(name).includes(base.secret)), [], "the password in the logs or the store")
      ok("its password is in no answer and no log")
    }
  } catch (error) {
    console.log(`FAIL ${engine}: ${error.stack.split("\n").slice(0, 6).join("\n")}`)
    if (shots) for (const { size, page } of pages) await page.shot(join(shots, `fail-${size}.png`)).catch(() => {})
    process.exitCode = 1
  } finally {
    await chrome?.close()
    if (process.exitCode && option("--keep")) console.log(dir)
    for (const [key] of story.tasks) vstack(shop, ["try", "stop", key])
    await stopAll()
    base.close()
    if (!(process.exitCode && option("--keep"))) {
      for (const folder of [dir, tailscale.dir]) {
        for (let i = 0; i < 40 && existsSync(folder); i++) {
          try { rmSync(folder, { recursive: true, force: true }) } catch { await sleep(250) }
        }
        if (existsSync(folder)) console.log(`left: ${folder}`)
      }
    }
  }
}

/** A project whose card has a command that migrates and the folder of its migrations. */
const withCommand = async ({ base, shop, home, tree, git, vstack, told, ok, get, post, good, view, starts, refused, stop, answer, settled, startOn, app, logOf, visit, shows, picture, pick, phoneOn, serve }) => {
  let page = null
  const quiet = vstack(tree("TDW-003"), ["attempt", "report", "TDW-003-A1", "--kind", "result", "--check", "1=seen", "--check", "2=seen"], "The waiting list is there.")
  assert(quiet.status === 0 && quiet.stderr.includes("--migrations"), "whoever reports without saying so is told", quiet.stderr)
  const loud = vstack(tree("TDW-001"), ["attempt", "report", "TDW-001-A1", "--kind", "result", "--check", "1=seen", "--check", "2=seen", "--migrations", "0014_berth_layers, 0015_layer_order"], "The map now tells free, taken and closed berths apart. Press a free one to book it.")
  same([loud.status, loud.stderr.includes("migrations")], [0, false], "and who says so is not")
  for (const key of ["TDW-001", "TDW-003"]) {
    told(shop, ["task", "check", key, "--item", "2", "--result", "pass", "--evidence", "A test"])
    told(shop, ["attempt", "finish", `${key}-A1`, "--status", "succeeded", "--override", "--reason", "somebody has to look at it"])
  }

  await serve()
  const brought = async (key) => { const own = await good(get(`/api/tasks/${key}/migrations`), "its migrations"); return [own.migrations.map((one) => one.name), own.marked, own.delivered] }
  same(await brought("TDW-001"), [["0014_berth_layers", "0015_layer_order"], true, true], "the review of one that says so")
  same(await brought("TDW-003"), [["0014_waiting"], null, true], "of one that does not")
  same((await brought("TDW-002"))[0], [], "and of one without migrations")
  ok("the review knows what each branch brings, and whether the agent said so")

  const first = await view("TDW-001")
  same([first.app.database.migrate.command, first.app.database.seed.command, first.app.accepted], ["npm run db:migrate", "npm run db:seed", false], "the commands to read")
  await refused("TDW-001", {}, "command_not_accepted")
  const agent = vstack(tree("TDW-001"), ["try", "--no-open"])
  assert(agent.status !== 0, "nor from a terminal without a person", agent.stderr)

  same((await view("TDW-002")).app.database, null, "a task without migrations is asked nothing")
  await starts("TDW-002", { accept: (await view("TDW-002")).app.fingerprint })
  const plain = await app("TDW-002")
  if (base.engine === "Postgres") same(plain, { name: "tidewater", berths: 3, layers: null }, "it uses the shared one")
  ok("a task without migrations starts on the shared one as before")

  await visit("TDW-001", "review")
  await picture("review-marked", "Brings 2 database migrations")
  await visit("TDW-003", "review")
  await picture("review-unmarked", "Changes 1 migration file")
  page = await visit("TDW-001")
  await picture("try-accept", "npm run db:migrate")
  await hit(page, "Accept")
  await shows(page, "This branch brings 2 migrations")
  await refused("TDW-001", {}, "choose_database")
  const waiting = vstack(tree("TDW-001"), ["try", "--no-open"])
  assert(waiting.status !== 0 && waiting.stderr.includes("0014_berth_layers"), "a terminal without a person does not choose", waiting.stderr)
  same([base.has("layer"), (await view("TDW-001")).state], [false, "idle"], "nothing ran")
  ok("nothing migrates until the person accepts the commands and chooses")
  page = await visit("TDW-001")
  await picture("try-copy", "A copy of the shared one")
  await pick("An empty one")
  await picture("try-empty", "An empty one")
  await pick("The shared one")
  await picture("try-shared", "TDW-002 is running on the shared one now")
  await pick("A copy of the shared one")
  await startOn(page, "TDW-001", "Migrate and start")
  const copied = await app("TDW-001")
  same([copied.berths, copied.layers, copied.name === base.shared], [3, 3, false], "its copy has the data and the change")
  same([base.has("layer"), (await app("TDW-002")).layers], [false, null], "the shared one has not, though somebody was in it")
  await shows(page, "Running")
  await picture("try-running", "Running")
  assert((await logOf("TDW-001")).some((line) => line.includes("applying 0014_berth_layers")), "the log says what ran", await logOf("TDW-001"))
  ok("a copy of the shared one, with somebody in it, leaves the shared one as it was")

  const [again, both] = [await answer("TDW-003", "empty"), await answer("TDW-001", "copy", { fresh: true })]
  await stop("TDW-001")
  await Promise.all([starts("TDW-003", again), starts("TDW-001", both)])
  const [empty, remade] = await Promise.all([app("TDW-003"), app("TDW-001")])
  same([empty.berths, remade.berths, empty.name === remade.name], [2, 3, false], "each one its own")
  ok("two tasks at once, one empty with test data and one made again")

  await stop("TDW-001")
  page = await visit("TDW-001")
  await picture("try-migrated", "2 migrations ran")
  put(tree("TDW-001"), { "changes/0016_broken.sql": "ALTER TABLE nowhere ADD COLUMN x int" })
  await refused("TDW-001", {}, "choose_database")
  page = await visit("TDW-001")
  await picture("try-again", "This branch brings 3 migrations")
  await startOn(page, "TDW-001", "Migrate and start")
  const broken = await settled("TDW-001", "failed")
  same([broken.reason.code, (await view("TDW-001")).app.database.chosen.failure.step, base.has("layer")], ["database_failed", "migrate", false], "it says where it failed")
  await picture("try-failed", "The migrations failed")
  put(tree("TDW-001"), { "changes/0016_broken.sql": "ALTER TABLE berth ADD COLUMN x int" })
  const seenNow = (await view("TDW-001")).app.database
  await starts("TDW-001", seenNow.pending ? await answer("TDW-001", "copy") : {})
  same((await app("TDW-001")).berths, 3, "trying again goes on with its copy")
  ok("one more migration asks again; one that fails says so, and trying again goes on")

  await phoneOn()
  await stop("TDW-003")
  await starts("TDW-003", await answer("TDW-003", "shared"), "phone")
  same([(await app("TDW-003")).berths, base.has("waiting"), base.has("layer")], [3, true, false], "the shared one, from the phone")
  await stop("TDW-003")
  await starts("TDW-003", await answer("TDW-003", "none"))
  same((await app("TDW-003")).berths, 3, "without migrating")
  ok("the shared one is migrated only when the person says so, also from the phone")

  await stop("TDW-001")
  const madeBefore = base.names()
  // Windows takes a moment to let go of the folder of a program that ended.
  await until("the folder to be free", () => { try { rmSync(tree("TDW-001"), { recursive: true, force: true }); return true } catch { return false } })
  git(shop, "worktree", "prune")
  const gone = vstack(shop, ["try", "status"])
  same(gone.status, 0, "vstack try status")
  if (madeBefore) same([madeBefore.some((name) => name.includes("001")), base.names().some((name) => name.includes("001")), base.names().includes("tidewater")], [true, false, true], "the databases left")
  same(base.has("waiting"), true, "the shared one goes on")
  ok("a removed worktree takes its database with it, and never the shared one")
}

/** A backend that migrates when it starts, whose card has no folder of migrations: only the word of the agent says what a branch brings. */
const onStart = async ({ base, shop, tree, vstack, told, ok, view, starts, refused, stop, answer, app, visit, shows, picture, serve }) => {
  const report = (key, migrations) => {
    const ran = vstack(tree(key), ["attempt", "report", `${key}-A1`, "--kind", "result", "--check", "1=seen", "--check", "2=seen", ...migrations], "It is there.")
    assert(ran.status === 0, `the result of ${key}`, ran.stderr)
    for (const item of ["1", "2"]) told(shop, ["task", "check", key, "--item", item, "--result", "pass", "--evidence", "A test"])
    told(shop, ["attempt", "finish", `${key}-A1`, "--status", "succeeded", "--override", "--reason", "somebody has to look at it"])
  }
  report("TDW-001", ["--migrations", "0014_berth_layers, 0015_layer_order"])
  report("TDW-002", ["--migrations", "none"])
  await serve()
  const accept = async (key) => ({ accept: (await view(key)).app.fingerprint })

  await starts("TDW-002", await accept("TDW-002"))
  const plain = await app("TDW-002")
  same((await view("TDW-002")).app.database, null, "a branch whose agent says none is asked nothing")
  if (base.engine === "Postgres") same([plain.name, plain.berths], [base.shared, 3], "and it uses the shared one")
  ok("on start: the agent says none, and the app starts without asking")

  const marked = (await view("TDW-001")).app.database
  same([marked.pending, marked.marked, marked.migrations.map((one) => one.name), marked.onStart, marked.migrate], [true, true, ["0014_berth_layers", "0015_layer_order"], "web", null], "the word of the agent is enough to ask")
  same(marked.options.map((one) => [one.choice, one.problem ?? null]), ["copy", "empty", "shared", "none"].map((choice) => [choice, null]), "the four of always")
  await refused("TDW-001", {}, "command_not_accepted")
  const page = await visit("TDW-001")
  await hit(page, "Accept")
  await shows(page, "This branch brings 2 migrations")
  await visit("TDW-001")
  await picture("start-marked", "This branch brings 2 migrations")
  await refused("TDW-001", {}, "choose_database")
  same([base.has("layer"), (await view("TDW-001")).state], [false, "idle"], "nothing ran")

  await starts("TDW-001", await answer("TDW-001", "copy"))
  const copied = await app("TDW-001")
  same([copied.berths, copied.layers, copied.name === base.shared, base.has("layer")], [3, 3, false, false], "a copy, and the shared one as it was")
  ok("on start: the mark of the agent asks, and a copy leaves the shared one as it was")

  await stop("TDW-001")
  await starts("TDW-001", await answer("TDW-001", "empty"))
  const empty = await app("TDW-001")
  same([empty.berths, base.has("layer")], [2, false], "an empty one with test data")
  await stop("TDW-001")
  await starts("TDW-001", await answer("TDW-001", "none"))
  same([(await app("TDW-001")).berths, base.has("layer")], [3, false], "the variables of the card stop it from migrating the shared one")
  ok("on start: an empty one gets its test data, and without migrating the shared one is not touched")

  const silent = (await view("TDW-003")).app.database
  same([silent.pending, silent.marked, silent.delivered, silent.migrations], [true, null, false, []], "nobody has said yet")
  await refused("TDW-003", {}, "choose_database")
  await visit("TDW-003")
  await picture("start-unsaid", "This may change the database")
  report("TDW-003", [])
  const mute = (await view("TDW-003")).app.database
  same([mute.pending, mute.marked, mute.delivered], [true, null, true], "nor does the result say it")
  same(base.has("waiting"), false, "nothing ran")
  await starts("TDW-003", await answer("TDW-003", "shared"))
  same([(await app("TDW-003")).berths, base.has("waiting"), base.has("layer")], [3, true, false], "the shared one, only when it was chosen")
  ok("on start: without a word it asks too, and migrates the shared one only if chosen")
}
const COMMAND = { files: HARBOUR, tasks: TASKS, values: ({ url }) => `DATABASE_URL=${url}\n`, card: () => `  database:\n${CARD}`, act: withCommand }
const ON_START = { files: BACKEND, tasks: TASKS, values: backendValues, card: (engine) => `  database:\n${backendCard(engine)}`, act: onStart }

/** An engine that VeinStack knows nothing of, with what an agent proposed for it. */
const ownCommands = async ({ base, shop, tree, git, vstack, told, ok, get, post, good, view, starts, refused, stop, answer, startOn, app, phoneOn, pages, visit, shows, picture, serve }) => {
  await serve()
  const own = ["create", "copy", "drop"].map((what) => MYSQL_CARD[what])
  const loose = vstack(shop, ["try", "setup", "--propose", "-"], JSON.stringify({ try: { database: { ...MYSQL_CARD, drop: `mysql -u me -p${base.secret.replaceAll(" ", "")} -e "DROP DATABASE {database}"` } } }))
  assert(loose.status !== 0 && loose.stderr.includes("a password goes in the .env files") && !loose.stderr.includes(base.secret.slice(0, 6)), "a command says no password, nor does the refusal", loose.stderr)
  told(shop, ["try", "setup", "--propose", "-"], JSON.stringify({ try: { database: MYSQL_CARD } }))
  const setup = (seat) => good(get("/api/environments/app?project=TDW", seat), "how it starts"), { proposal } = await setup()
  same([proposal.database.name, proposal.database.problem ?? null], [base.shared, null], "where its variables lead")
  let page = await visit(null)
  for (const { page } of pages) await press(page, "How it starts")
  for (const text of ["To make one", "To copy the shared one", "To delete one"]) await shows(page, text)
  await picture("mysql-proposal", "To make one")
  assert(vstack(shop, ["try", "setup"]).stdout.includes(own[2]), "a terminal says them too")
  await hit(page, "Accept the proposal")
  await until("the proposal to be accepted", async () => !(await setup()).proposal)
  const kept = (await setup()).settings.database
  same(["create", "copy", "drop"].map((what) => kept[what]), own, "they are kept as they were read")
  ok("an agent proposes the commands, and the person reads and accepts them on the page")

  page = await visit(null)
  for (const { page } of pages) await hit(page, "Start TDW-001")
  await picture("mysql-first-start", "Deletes one that VeinStack made")
  for (const { page } of pages) assert(await seen(page, "Makes a database for the task") && await seen(page, "Copies the shared one into it"), "the page of the environments shows them all")
  await hit(page, "Cancel")

  const first = await view("TDW-001")
  same([first.app.accepted, ...["create", "copy", "drop"].map((what) => first.app.database.commands[what].command)], [false, ...own], "a start asks for them again, with the others")
  await phoneOn()
  await refused("TDW-001", { accept: first.app.fingerprint }, "accept_on_computer", "phone")
  same((await post("/api/environments/app/save?project=TDW", { settings: {} }, "phone")).json.code, "env_on_computer", "nor does a phone change them")
  await refused("TDW-001", {}, "command_not_accepted")
  await visit("TDW-001")
  await picture("mysql-accept", "New database")
  page = await visit("TDW-001")
  await hit(page, "Accept")
  await shows(page, "This branch brings 2 migrations")
  same(base.names(), ["tide-water & sons 50%", "tide_of_others"], "nothing ran")
  await startOn(page, "TDW-001", "Migrate and start")
  const copied = await app("TDW-001")
  same([copied.berths, copied.layers, copied.name.replace(/[0-9a-f]{6}$/, ""), base.has("layer")], [3, 3, "tide_water_sons_50__tdw_001_", false], "its copy has the data and the change, and the shared one has not")
  await picture("mysql-running", "Running")
  ok("it makes and fills a copy, migrates it and leaves the shared one as it was")

  await starts("TDW-003", await answer("TDW-003", "empty"))
  const empty = await app("TDW-003")
  same([empty.berths, empty.name === copied.name, base.has("waiting")], [2, false, false], "an empty one with test data")
  await starts("TDW-001", { ...await answer("TDW-001", "copy", { fresh: true }), restart: true })
  const again = await app("TDW-001")
  same([again.berths, base.names().length], [3, 4], "one made again takes the place of the one before")
  ok("an empty one gets its test data, and one made again takes the place of the one before")

  await stop("TDW-001")
  const { settings } = await setup()
  await good(post("/api/environments/app/save?project=TDW", { settings: { ...settings, database: { ...settings.database, drop: `${MYSQL_CARD.drop} ` + "& rem" } } }), "another command to delete them")
  await refused("TDW-001", {}, "command_not_accepted")
  await refused("TDW-001", { accept: first.app.fingerprint }, "command_not_accepted")
  const next = await view("TDW-001")
  await starts("TDW-001", { accept: next.app.fingerprint })
  same((await app("TDW-001")).name, again.name, "its database is the one it had")
  await stop("TDW-001")
  ok("a command that changes is read and accepted again")

  const gone = base.names().filter((name) => name.includes("001"))
  await until("the folder to be free", () => { try { rmSync(tree("TDW-001"), { recursive: true, force: true }); return true } catch { return false } })
  git(shop, "worktree", "prune")
  same([gone.length, vstack(shop, ["try", "status"]).status], [1, 0], "vstack try status")
  same([base.names().length, base.names().some((name) => name.includes("001")), base.names().includes(base.shared), base.names().includes("tide_of_others"), base.has("layer")], [3, false, true, true, false], "the databases left")
  same(readdirSync(process.env.TEMP).filter((name) => name.startsWith("tide_water_sons")), [], "no copy of the data is left in a file")
  ok("a removed worktree takes its database with it, and never the shared one nor that of others")
}
const OWN = {
  files: { ...HARBOUR, "db.mjs": MYSQL_DB }, tasks: TASKS, card: () => "", act: ownCommands,
  values: ({ values }) => Object.entries(values).map(([name, value]) => `${name}='${value}'\n`).join(""),
}

const only = option("--only"), part = option("--part")
const stories = [["command", COMMAND], ["start", ON_START]].filter(([name]) => !part || part === name).map(([, story]) => story)
for (const story of stories) {
  if (!only || only === "sqlite") await walk(sqlite, story)
  if (server && (!only || only === "postgres")) await walk(postgres, story)
}
if (server && (!only || only === "docker") && part !== "start") await walk(postgres, COMMAND, true)
if (mysqlServer && (!only || only === "mysql") && part !== "start") await walk(mysql, OWN)
if (!server) console.log("--   Postgres: no --postgres ADDRESS, so only SQLite was tried")
