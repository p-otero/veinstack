// The invented app that databases.mjs starts, over any engine, and the servers its shared database is in: a fake Docker or
// the one of this computer. Everything the app keeps is a list of words, so its migrations are the same with every engine.
import { execFileSync, spawnSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { dirname, join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { buildFakeDocker } from "../../board/fixtures/data-home.mjs"
import { change, dockerDaemon, emptyDocker, makeContainer, readDocker } from "../../board/fixtures/fake-docker.mjs"
import { sleep, until } from "./browser.mjs"
import { assert } from "./person.mjs"

export const put = (root, files) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
}
export const freePort = () => new Promise((done) => {
  const probe = createServer().listen(0, "127.0.0.1", () => {
    const { port } = probe.address()
    probe.close(() => done(port))
  })
})

/** Puts together the address from the variables the project has it in. */
const REACH = `const { DATABASE_URL, HARBOUR_ADDRESS, HARBOUR_USER, HARBOUR_PASSWORD, DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME } = process.env
export let address = DATABASE_URL ?? HARBOUR_ADDRESS?.replace(/^jdbc:/, "") ?? ""
if (DB_NAME) address = "pieces://" + encodeURIComponent(DB_USER) + ":" + encodeURIComponent(DB_PASSWORD) + "@" + DB_HOST + ":" + DB_PORT + "/" + encodeURIComponent(DB_NAME)
if (HARBOUR_USER) {
  const url = new URL(address)
  url.username = encodeURIComponent(HARBOUR_USER)
  url.password = encodeURIComponent(HARBOUR_PASSWORD)
  address = url.href
}
export const url = address.startsWith("file:") ? null : new URL(address)
export const at = url ? url.host : address.slice(5)
`
const CLIENT = `import { createRequire } from "node:module"
const need = createRequire(process.env.HARBOUR_CLIENTS + "/")
`
/** What the app asks each engine: every word it keeps, one more, and a connection that stays open. */
const ENGINES = {
  sqlite: `import { DatabaseSync } from "node:sqlite"
const open = (work) => { const db = new DatabaseSync(at); try { db.exec("CREATE TABLE IF NOT EXISTS word (text text)"); return work(db) } finally { db.close() } }
export const rows = async () => open((db) => db.prepare("SELECT text FROM word").all().map((row) => row.text))
export const add = async (text) => open((db) => db.prepare("INSERT INTO word VALUES (?)").run(text))
export const stay = async () => new DatabaseSync(at)
`,
  harbourdb: `import { connect } from "node:net"
const ask = (op, row) => new Promise((done, failed) => {
  const socket = connect(Number(url.port), url.hostname)
  let said = ""
  socket.on("error", failed).on("close", () => failed(Error("the server closed the connection"))).on("data", (data) => {
    said += data
    const [, answer] = said.split("\\n")
    if (!said.endsWith("\\n") || !answer) return
    const { rows, error } = JSON.parse(answer)
    socket.destroy()
    if (error) failed(Error(error)); else done(rows)
  })
  socket.write(JSON.stringify({ user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), database: decodeURIComponent(url.pathname.slice(1)), op, row }) + "\\n")
})
export const rows = () => ask("rows")
export const add = (text) => ask("add", text)
export const stay = async () => connect(Number(url.port), url.hostname).on("error", () => {})
`,
  postgres: `${CLIENT}const { Client } = need("pg")
const enter = async () => { const db = new Client({ connectionString: address }); db.on("error", () => {}); await db.connect(); return db }
const ask = async (sql, values) => { const db = await enter(); try { await db.query("CREATE TABLE IF NOT EXISTS word (at serial, text text)"); return (await db.query(sql, values)).rows } finally { await db.end() } }
export const rows = async () => (await ask("SELECT text FROM word ORDER BY at")).map((row) => row.text)
export const add = (text) => ask("INSERT INTO word (text) VALUES ($1)", [text])
export const stay = enter
`,
  mysql: `${CLIENT}const mysql = need("mysql2/promise")
const enter = async () => { const db = await mysql.createConnection({ host: url.hostname, port: Number(url.port), user: decodeURIComponent(url.username), password: decodeURIComponent(url.password), database: decodeURIComponent(url.pathname.slice(1)), allowPublicKeyRetrieval: true }); db.on("error", () => {}); return db }
const ask = async (sql, values) => { const db = await enter(); try { await db.query("CREATE TABLE IF NOT EXISTS word (at int auto_increment primary key, text text)"); return (await db.query(sql, values))[0] } finally { await db.end() } }
export const rows = async () => (await ask("SELECT text FROM word ORDER BY at")).map((row) => row.text)
export const add = (text) => ask("INSERT INTO word (text) VALUES (?)", [text])
export const stay = enter
`,
  mongo: `${CLIENT}const { MongoClient } = need("mongodb")
const enter = () => new MongoClient(address, { serverSelectionTimeoutMS: 5000 }).connect()
const ask = async (work) => { const client = await enter(); try { return await work(client.db().collection("word")) } finally { await client.close() } }
export const rows = () => ask(async (words) => (await words.find().sort({ _id: 1 }).toArray()).map((row) => row.text))
export const add = (text) => ask((words) => words.insertOne({ text }))
export const stay = enter
`,
}
const MIGRATE = `import { readdirSync, readFileSync } from "node:fs"
import { add, rows } from "./db.mjs"
const done = await rows()
for (const name of readdirSync("changes").sort()) {
  if (done.includes("migrated " + name)) continue
  console.log("applying " + name)
  const words = readFileSync("changes/" + name, "utf8")
  if (words.startsWith("broken")) { console.error("there is no table 'nowhere'"); process.exit(1) }
  if (words) await add(words)
  await add("migrated " + name)
}
`
const SEED = `import { add } from "./db.mjs"
await add("berth T1")
await add("berth T2")
console.log("2 berths for tests")
`
/** `node add.mjs berth A4`, and every word as JSON. */
const ADD = `import { add, rows } from "./db.mjs"
if (process.argv.length > 2) await add(process.argv.slice(2).join(" "))
console.log(JSON.stringify(await rows()))
`
const APP = `import { createServer } from "node:http"
const { at, rows, stay } = await import("./db.mjs")
const held = await stay()
createServer(async (request, response) => {
  response.setHeader("content-type", "application/json")
  const words = await rows().catch((error) => [String(error.message)])
  response.end(JSON.stringify({ at, berths: words.filter((word) => word.startsWith("berth ")).length, layers: words.includes("layer pontoon"), words }))
}).listen(process.env.PORT, "127.0.0.1", () => console.log("Harbour ready"))
`
const base = (engine, scripts) => ({
  ".gitignore": "node_modules\n.env\n*.db\n*.db-*\n",
  "package.json": JSON.stringify({ name: "tidewater", private: true, type: "module", ...(scripts ? { scripts } : {}) }),
  "changes/0013_berths.txt": "",
  "reach.mjs": REACH,
  "db.mjs": `import { address, at, url } from "./reach.mjs"\nexport { at }\n${ENGINES[engine]}`,
  "migrate.mjs": MIGRATE, "seed.mjs": SEED, "add.mjs": ADD, "app.mjs": APP,
})
const node = (file) => `node --env-file-if-exists=.env ${file}`

/** A project whose card has a command that migrates and the folder of its migrations. */
export const harbour = (engine) => base(engine, { dev: "node app.mjs", "db:migrate": node("migrate.mjs"), "db:seed": node("seed.mjs") })
export const harbourCard = (own) => `  database:
${own.pieces ? "    variables: { host: DB_HOST, port: DB_PORT, user: DB_USER, password: DB_PASSWORD, name: DB_NAME }\n    engine: mysql\n" : "    variable: DATABASE_URL\n"}    migrations: [changes]
    migrate: npm run db:migrate
    seed: npm run db:seed
${own.card ?? ""}`
export const harbourValues = ({ url, pieces }) => {
  if (!pieces) return `DATABASE_URL=${url}\n`
  const { hostname, port, username, password, pathname } = new URL(url)
  return Object.entries({ DB_HOST: hostname, DB_PORT: port, DB_USER: username, DB_PASSWORD: password, DB_NAME: pathname.slice(1) }).map(([name, value]) => `${name}='${decodeURIComponent(value)}'\n`).join("")
}

/** A backend that migrates by itself each time it starts, unless a variable says no. On a server its user and password are apart
 *  from its address, which is the one of another language. */
export const backend = (engine) => ({ ...base(engine), "app.mjs": `if (process.env.HARBOUR_MIGRATE !== "off") await import("./migrate.mjs")\n${APP}` })
export const backendCard = ({ engine }) => `  database:
    variable: HARBOUR_ADDRESS
${engine === "sqlite" ? "" : "    variables: { user: HARBOUR_USER, password: HARBOUR_PASSWORD }\n"}    migratesOnStart: web
    withoutMigrating: { HARBOUR_MIGRATE: "off" }
    seed: ${node("seed.mjs")}
`
export const backendValues = ({ engine, url }) => {
  if (engine === "sqlite") return `HARBOUR_ADDRESS=${url}\n`
  const { protocol, host, pathname, username, password } = new URL(url)
  return `HARBOUR_ADDRESS=jdbc:${protocol}//${host}${pathname}\nHARBOUR_USER=${decodeURIComponent(username)}\nHARBOUR_PASSWORD=${decodeURIComponent(password)}\n`
}

/** What the shared database has before anybody comes. */
export const FIRST_WORDS = ["berth A1", "berth A2", "berth A3", "migrated 0013_berths.txt"]
const newPassword = () => `tide%${randomBytes(9).toString("hex")}`
const quiet = { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }

export const sqliteShared = (dir, shop) => {
  const open = (work) => { const db = new DatabaseSync(join(shop, "harbour.db")); try { return work(db) } finally { db.close() } }
  return {
    engine: "sqlite", title: "SQLite", secret: null, shared: "harbour.db", url: "file:./harbour.db", env: {},
    make: async () => open((db) => { db.exec("CREATE TABLE word (text text)"); for (const word of FIRST_WORDS) db.prepare("INSERT INTO word VALUES (?)").run(word) }),
    close: () => {},
  }
}

export const FAKE_IMAGE = "harbourdb:3"
/** A container of the fake Docker, as Compose makes them. */
export const fakeShared = async (dir) => {
  const home = join(dir, "docker"), bin = join(dir, "bin"), port = await freePort(), secret = newPassword(), log = join(dir, "docker.log")
  mkdirSync(join(home, "volumes"), { recursive: true })
  const cli = buildFakeDocker(bin)
  const state = emptyDocker({ [FAKE_IMAGE]: { database: true, Env: ["HARBOUR_VERSION=3"], Volumes: { "/data": {} }, ExposedPorts: { "7432/tcp": {} } } })
  const env = { VSTACK_DOCKER_CLI: cli, VSTACK_FAKE_DOCKER_DIR: home, VSTACK_FAKE_DOCKER_LOG: log }
  const docker = (...args) => execFileSync(cli, args, { env: { ...process.env, ...env }, ...quiet })
  writeFileSync(join(home, "state.json"), JSON.stringify(state))
  const daemon = dockerDaemon(home)
  const container = "tidewater-db-1"
  return {
    engine: "harbourdb", title: "harbourdb in the fake Docker", secret, shared: "tidewater", port, container, env, image: FAKE_IMAGE, dir: home, log, change: (work) => change(work, home),
    url: `harbourdb://tide:${encodeURIComponent(secret)}@127.0.0.1:${port}/tidewater`,
    make: async () => {
      change((now) => makeContainer(now, container, {
        Image: FAKE_IMAGE, Env: ["DB_USER=tide", `DB_PASSWORD=${secret}`, "DB_NAME=tidewater"], Labels: { "com.docker.compose.project": "tidewater", "com.docker.compose.service": "db" },
        HostConfig: { Binds: ["tidewater_data:/data"], PortBindings: { "7432/tcp": [{ HostIp: "", HostPort: String(port) }] } },
      }, home), home)
      docker("start", container)
    },
    /** Every container and volume there is, by name. */
    all: () => { const now = readDocker(home); return { containers: Object.values(now.containers).map((one) => ({ name: one.Name.slice(1), on: one.State.Running, paused: one.State.Paused, labels: one.Config.Labels ?? {}, id: one.Id })), volumes: Object.keys(now.volumes) } },
    start: (name) => docker("start", name), stop: (name) => docker("stop", name), pause: (name) => docker("pause", name), unpause: (name) => docker("unpause", name),
    /** `slow-copy`, `off` and the others that the fake one looks at; null takes it away. */
    say: (name, text) => text === null ? rmSync(join(home, name), { force: true }) : writeFileSync(join(home, name), String(text)),
    close: () => new Promise((done) => { daemon.once("exit", done); daemon.stdin.end() }),
  }
}

/** The label of everything this check makes in a real Docker, and what tells one run from another. */
export const PROBE = "vstack-probe"
const REAL = {
  postgres: { title: "Postgres", image: "postgres:17", inner: 5432, data: "/var/lib/postgresql/data", scheme: "postgres", env: (secret) => ({ POSTGRES_USER: "tide", POSTGRES_PASSWORD: secret, POSTGRES_DB: "tidewater" }) },
  mariadb: { title: "MariaDB", image: "mariadb:11.8", inner: 3306, data: "/var/lib/mysql", scheme: "mysql", client: "mysql", pieces: true, env: (secret) => ({ MARIADB_USER: "tide", MARIADB_PASSWORD: secret, MARIADB_DATABASE: "tidewater", MARIADB_RANDOM_ROOT_PASSWORD: "yes" }) },
  mysql: { title: "MySQL", image: "mysql:8.4", inner: 3306, data: "/var/lib/mysql", scheme: "mysql", client: "mysql", env: (secret) => ({ MYSQL_USER: "tide", MYSQL_PASSWORD: secret, MYSQL_DATABASE: "tidewater", MYSQL_RANDOM_ROOT_PASSWORD: "yes" }) },
  mongo: { title: "MongoDB", image: "mongo:8", inner: 27017, data: "/data/db", scheme: "mongodb", query: "?authSource=admin", env: (secret) => ({ MONGO_INITDB_ROOT_USERNAME: "tide", MONGO_INITDB_ROOT_PASSWORD: secret, MONGO_INITDB_DATABASE: "tidewater" }) },
}
export const REAL_ENGINES = Object.keys(REAL)

/** The Docker of this computer, on Windows or in WSL. Only what has the label of the check is ever asked for. */
export const realDocker = () => {
  const direct = spawnSync("docker", ["version"], quiet).status === 0
  const distro = direct ? null : execFileSync("wsl.exe", ["--list", "--quiet", "--running"], { encoding: "utf16le", stdio: ["ignore", "pipe", "ignore"] }).split(/\r?\n/).map((name) => name.trim()).find((name) => name && !name.startsWith("docker-desktop"))
  assert(direct || distro, "this check needs a Docker that is on")
  const run = (args, env = {}) => direct
    ? execFileSync("docker", args, { ...quiet, env: { ...process.env, ...env } }).trim()
    : execFileSync("wsl.exe", ["-d", distro, "--exec", "docker", ...args], { ...quiet, env: { ...process.env, ...env, WSLENV: Object.keys(env).join(":") } }).trim()
  return run
}

export const realShared = async (name, docker) => {
  const own = REAL[name], port = await freePort(), secret = newPassword(), container = `vstack-probe-${name}-${randomBytes(3).toString("hex")}`
  const values = own.env(secret)
  const lines = (text) => text.split(/\r?\n/).filter(Boolean)
  return {
    engine: own.client ?? name, title: own.title, secret, shared: "tidewater", port, container, image: own.image, pieces: own.pieces, env: { VSTACK_DOCKER_LABEL: PROBE }, docker,
    url: `${own.scheme}://tide:${encodeURIComponent(secret)}@127.0.0.1:${port}/tidewater${own.query ?? ""}`,
    make: async () => {
      docker(["volume", "create", "--label", PROBE, container])
      docker(["run", "-d", "--name", container, "--label", PROBE, "-v", `${container}:${own.data}`, "-p", `127.0.0.1:${port}:${own.inner}`, ...Object.keys(values).flatMap((key) => ["-e", key]), own.image], values)
    },
    all: () => {
      const containers = lines(docker(["ps", "-a", "--filter", `label=${PROBE}`, "--format", "{{.Names}}|{{.State}}|{{.ID}}"])).map((line) => { const [own, state, id] = line.split("|"); return { name: own, on: state === "running" || state === "paused", paused: state === "paused", id } })
      return { containers, volumes: lines(docker(["volume", "ls", "--filter", `label=${PROBE}`, "--format", "{{.Name}}"])) }
    },
    start: (one) => docker(["start", one]), stop: (one) => docker(["stop", "-t", "10", one]), pause: (one) => docker(["pause", one]), unpause: (one) => docker(["unpause", one]),
    close: () => {
      try { docker(["rm", "-f", "-v", container]) } catch { /* it was not made */ }
      try { docker(["volume", "rm", container]) } catch { /* nor this */ }
    },
  }
}

/** The clients of the real engines, in a folder of their own: the app needs them, and VeinStack does not. */
export const realClients = (folder) => {
  if (!existsSync(join(folder, "node_modules/mongodb"))) {
    mkdirSync(folder, { recursive: true })
    execFileSync("npm install --no-audit --no-fund --silent pg mysql2 mongodb", { cwd: folder, shell: true, stdio: "inherit" })
  }
  return folder
}

/** Asks the shared database until it answers, and puts the first words in it. */
export const fill = async (shared, shop, env) => {
  let trouble = ""
  const say = (...words) => { const ran = spawnSync(process.execPath, ["--no-warnings", "--env-file=.env", "add.mjs", ...words], { cwd: shop, env, encoding: "utf8" }); trouble = ran.stderr; return ran.status === 0 ? JSON.parse(ran.stdout) : null }
  const answers = (what) => until(`${shared.title} ${what}`, async () => { if (say()) return true; await sleep(500); return false }, 90_000).catch((error) => { throw Error(`${error.message}: ${trouble}`) })
  await answers("to answer")
  // The first server of some images ends once it has made its database, and another one starts.
  await sleep(shared.docker ? 2000 : 0)
  await answers("to go on")
  if (shared.engine !== "sqlite") for (const word of FIRST_WORDS) assert(say(...word.split(" ")), `${word} in the shared one`)
}
export const readText = (path) => { try { return readFileSync(path, "utf8") } catch { return "" } }
