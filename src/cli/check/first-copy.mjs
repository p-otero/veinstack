// The first copy of an NF folder, with the program as a person runs it: another process writing to NF's database, a copy cut
// off half way and several commands at once. Everything lives in a temporary user folder with invented data.
//
//   node --no-warnings src/cli/check/first-copy.mjs EXE
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const FILES = 600;
const FILE_BYTES = 128 * 1024;

if (process.argv[2] === "write") {
  const [file, mode] = process.argv.slice(3);
  const open = () => {
    const db = new DatabaseSync(file);
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL");
    return db;
  };
  let db = open();
  for (let n = 0; ; n += 1) {
    db.exec(`BEGIN IMMEDIATE;
      INSERT INTO route_blocks (id, machine_id, provider_instance_id, model, reason, source, blocked_at, updated_at) VALUES ('${mode}${n}', 'm', 'p', 'm', 'other', 'manual', 't', 't');
      INSERT INTO route_probes (id, machine_id, provider_instance_id, model, result, probed_at, updated_at) VALUES ('${mode}${n}', 'm', 'p', 'm', 'ok', 't', 't');
      COMMIT`);
    if (n === 0) process.stdout.write("writing\n");
    if (mode === "reopens") {
      db.close();
      db = open();
    }
  }
}

const program = resolve(process.argv[2]);
const root = realpathSync(mkdtempSync(join(tmpdir(), "vs-first-")));
const failures = [];
const check = (name, ok, found = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `  ${found}`}`);
  if (!ok) failures.push(name);
};

const environment = (user, more = {}) => {
  const env = {};
  for (const [name, value] of Object.entries(process.env)) if (!/^(NF_|VSTACK_|T3|CLAUDE|CODEX)/i.test(name)) env[name] = value;
  return { ...env, USERPROFILE: user, HOME: user, LOCALAPPDATA: join(user, "local"), VSTACK_T3_STATE: join(user, "no.sqlite"), VSTACK_PI_SESSIONS: join(user, "no-pi"), VSTACK_OFFLINE: "1", ...more };
};

/** A user folder with an NF that has a database, attachments and a log. */
const newUser = (name) => {
  const user = join(root, name);
  const [made, nf] = [join(user, "made"), join(user, ".nf")];
  for (const dir of [made, join(nf, "serve"), join(nf, "artifacts", "app", "APP-001", "APP-001-A1")]) mkdirSync(dir, { recursive: true });
  spawnSync(program, ["route", "list"], { env: environment(user, { VSTACK_HOME: made }), cwd: user });
  renameSync(join(made, readdirSync(made).find((file) => file.endsWith(".db"))), join(nf, "nf.db"));
  rmSync(made, { recursive: true });
  writeFileSync(join(nf, "config.yaml"), "serve:\n  autoStart: false\n");
  writeFileSync(join(nf, "serve", "serve.log"), "NF's log\n");
  const db = new DatabaseSync(join(nf, "nf.db"));
  db.exec(`PRAGMA foreign_keys = OFF; BEGIN;
    INSERT INTO projects (id, machine_id, name, root_path, prefix, created_at) VALUES ('p1', 'm', 'app', 'C:/app', 'APP', '2026-01-01T00:00:00.000Z');
    INSERT INTO tasks (id, machine_id, project_id, seq, key, title, goal, status, created_at, updated_at) VALUES ('t1', 'm', 'p1', 1, 'APP-001', 'first', 'g', 'working', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    INSERT INTO attempts (id, machine_id, task_id, seq, key, kind, status, mechanism, started_at, updated_at) VALUES ('a1', 'm', 't1', 1, 'APP-001-A1', 'implementation', 'active', 'fork', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');`);
  const add = db.prepare("INSERT INTO attempt_attachments (id, machine_id, attempt_id, kind, name, path, bytes, sha256, created_at) VALUES (?, 'm', 'a1', 'file', ?, ?, ?, 's', '2026-01-01T00:00:00.000Z')");
  for (let i = 0; i < FILES; i += 1) {
    const path = join(nf, "artifacts", "app", "APP-001", "APP-001-A1", `file ${String(i)}.bin`);
    writeFileSync(path, Buffer.alloc(FILE_BYTES, i % 251));
    add.run(String(i), `file ${String(i)}`, path, FILE_BYTES);
  }
  db.exec("COMMIT");
  db.close();
  return { user, nf, home: join(user, ".veinstack") };
};

const start = (user, args = ["route", "list", "--json"]) => {
  const child = spawn(program, args, { env: environment(user), cwd: user });
  let [out, err] = ["", ""];
  child.stdout.on("data", (part) => (out += part));
  child.stderr.on("data", (part) => (err += part));
  return { child, ended: new Promise((done) => child.on("close", (code) => done({ code, out, err }))) };
};

const COPIED = /copied the NF board in /;

const whole = (label, { user, home }) => {
  const db = new DatabaseSync(join(home, readdirSync(home).find((file) => file.endsWith(".db"))), { readOnly: true });
  const one = (sql) => Object.values(db.prepare(sql).get())[0];
  check(`${label}: the database is sound`, one("PRAGMA integrity_check") === "ok");
  check(`${label}: no transaction is cut in two`, one("SELECT count(*) FROM route_blocks") === one("SELECT count(*) FROM route_probes"));
  const paths = db.prepare("SELECT path FROM attempt_attachments").all().map((row) => row.path);
  const lost = paths.filter((path) => !path.startsWith(join(home, "artifacts")) || !existsSync(path));
  check(`${label}: every attachment is in the new folder`, paths.length === FILES && lost.length === 0, `${String(paths.length)} rows, lost ${String(lost[0])}`);
  db.close();
  const left = readdirSync(user).filter((name) => name.startsWith(".veinstack."));
  check(`${label}: nothing half made is left`, left.length === 0, left.join());
  check(`${label}: NF's server stays behind`, !existsSync(join(home, "serve")));
};

const until = async (ready) => {
  const end = Date.now() + 20_000;
  while (!ready()) {
    if (Date.now() > end) throw new Error("waited for too long");
    await new Promise((next) => setTimeout(next, 2));
  }
};

const besideWriter = async (mode) => {
  const place = newUser(mode);
  const writer = spawn(process.execPath, ["--no-warnings", fileURLToPath(import.meta.url), "write", join(place.nf, "nf.db"), mode], { stdio: ["ignore", "pipe", "pipe"] });
  let trouble = "";
  writer.stderr.on("data", (part) => (trouble += part));
  await new Promise((ready) => writer.stdout.once("data", ready));
  const ran = await start(place.user).ended;
  const alive = writer.exitCode === null;
  const gone = new Promise((done) => writer.once("close", done));
  writer.kill();
  await gone;
  check(`${mode}: the command answers`, ran.code === 0 && COPIED.test(ran.err), JSON.stringify(ran));
  check(`${mode}: the writer never noticed`, alive && trouble === "", trouble);
  whole(mode, place);
};

const cutOff = async () => {
  const place = newUser("cut");
  const half = join(place.user, ".veinstack.copy", "artifacts", "app", "APP-001", "APP-001-A1");
  const first = start(place.user);
  await until(() => existsSync(half) && readdirSync(half).length > 5);
  first.child.kill();
  await first.ended;
  check("cut: the data folder does not exist", existsSync(half) && !existsSync(place.home));
  writeFileSync(join(place.user, ".veinstack.copy", "stale"), "");
  const second = await start(place.user).ended;
  check("cut: the next command copies again", second.code === 0 && COPIED.test(second.err), JSON.stringify(second));
  check("cut: it starts from nothing", !existsSync(join(place.home, "stale")));
  whole("cut", place);
};

const together = async () => {
  const place = newUser("together");
  const before = readdirSync(place.nf);
  const all = await Promise.all(Array.from({ length: 6 }, () => start(place.user).ended));
  check("together: every command answers", all.every((ran) => ran.code === 0 && ran.out === all[0].out), JSON.stringify(all));
  check("together: only one copies", all.filter((ran) => COPIED.test(ran.err)).length === 1);
  check("together: NF's folder holds what it held", readdirSync(place.nf).join() === before.join(), readdirSync(place.nf).join());
  whole("together", place);
  rmSync(place.nf, { recursive: true });
  const shown = await start(place.user, ["attempt", "show", "APP-001-A1", "--attachments", "--json", "--project", "app"]).ended;
  check("together: without NF the attachments are still there", shown.code === 0 && shown.out.includes("file 599") && !shown.out.includes(".nf\\\\"), shown.err);
};

try {
  await Promise.all([besideWriter("writes"), besideWriter("reopens"), cutOff(), together()]);
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}
console.log(failures.length === 0 ? "first copy: ok" : `first copy: ${String(failures.length)} failed`);
process.exitCode = failures.length === 0 ? 0 : 1;
