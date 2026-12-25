// A Docker for tests, with its containers, volumes and images in the folder `$VSTACK_FAKE_DOCKER_DIR`. It answers what
// vstack asks through `docker system dial-stdio`. Its containers are programs of this computer that listen on their ports:
//   harbourdb  a database. It greets whoever comes and takes one order per line, `{user, password, database, op, row}`.
//              Its rows are in its volume, `/data`. It takes DB_USER, DB_PASSWORD and DB_NAME when the volume is empty.
//   any other  accepts connections and says nothing, like redis.
// `off` in the folder turns Docker off, and `docker desktop start` or starting the service in WSL takes it away.
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = process.env.VSTACK_FAKE_DOCKER_DIR ?? "";
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const again = (work) => {
  for (let left = 200; ; left--) {
    try { return work(); } catch (e) { if (left === 0 || !["EPERM", "EBUSY", "EACCES", "EEXIST"].includes(e.code)) throw e; }
    pause(10);
  }
};

export const emptyDocker = (images = {}) => ({ containers: {}, volumes: {}, images });
export const readDocker = (dir = DIR) => again(() => JSON.parse(readFileSync(join(dir, "state.json"), "utf8")));
export const change = (work, dir = DIR) => {
  const lock = join(dir, "lock"), file = join(dir, "state.json");
  again(() => mkdirSync(lock));
  try {
    const state = readDocker(dir);
    const answer = work(state);
    writeFileSync(`${file}.new`, JSON.stringify(state, null, 1));
    again(() => renameSync(`${file}.new`, file));
    return answer;
  } finally { rmSync(lock, { recursive: true, force: true }); }
};
const newId = () => randomBytes(32).toString("hex");
const volumeDir = (name, dir = DIR) => join(dir, "volumes", name);
const pausedFile = (id) => join(DIR, `paused-${id.slice(0, 12)}`);
export const imageId = (name) => `sha256:${createHash("sha256").update(name).digest("hex")}`;
const imageOf = (state, name) => Object.entries(state.images).find(([own]) => own === name || imageId(own) === name);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

function containerOf(state, name) {
  return state.containers[name] ?? Object.values(state.containers).find((one) => one.Name === `/${name}` || (name.length >= 12 && one.Id.startsWith(name)));
}

/** A container whose program is gone ended by itself. */
function settle(one) {
  if (one.State.Running && one.pid && !alive(one.pid)) Object.assign(one.State, { Running: false, Paused: false, Status: "exited", ExitCode: one.State.ExitCode || 137, FinishedAt: new Date().toISOString() });
  return one;
}

const portsOf = (one) => Object.entries(one.HostConfig.PortBindings ?? {}).flatMap(([inner, outer]) => (outer ?? []).map((to) => ({ IP: to.HostIp || "0.0.0.0", PrivatePort: Number.parseInt(inner, 10), PublicPort: Number(to.HostPort), Type: "tcp" })));

function listed(one) {
  settle(one);
  return {
    Id: one.Id, Names: [one.Name], Image: one.Config.Image, ImageID: one.Image, Labels: one.Config.Labels ?? {}, Mounts: one.Mounts,
    State: one.State.Paused ? "paused" : one.State.Status, Status: one.State.Running ? "Up 2 minutes" : `Exited (${one.State.ExitCode}) 3 minutes ago`, Ports: one.State.Running ? portsOf(one) : [],
  };
}

export function makeContainer(state, name, body, dir = DIR) {
  const found = imageOf(state, body.Image);
  if (!found) return [404, { message: `No such image: ${body.Image}` }];
  if (Object.values(state.containers).some((one) => one.Name === `/${name}`)) return [409, { message: `Conflict. The container name "/${name}" is already in use` }];
  const image = found[1];
  const Mounts = [];
  for (const bind of body.HostConfig?.Binds ?? []) {
    const at = /^(.*?[^\\/]):(\/[^:]*)(?::(.*))?$/.exec(bind);
    const from = at[1];
    const RW = !(at[3] ?? "").split(",").includes("ro");
    if (/^[a-zA-Z0-9][\w.-]*$/.test(from)) {
      state.volumes[from] ??= { Name: from, Labels: {} };
      mkdirSync(volumeDir(from, dir), { recursive: true });
      Mounts.push({ Type: "volume", Name: from, Source: `/var/lib/docker/volumes/${from}/_data`, Destination: at[2], RW });
    } else Mounts.push({ Type: "bind", Source: from, Destination: at[2], RW });
  }
  for (const mount of body.HostConfig?.Mounts ?? []) {
    const Source = mount.Source;
    if (mount.Type === "volume") {
      if (!state.volumes[Source]) return [404, { message: `No such volume: ${Source}` }];
      Mounts.push({ Type: "volume", Name: Source, Source: `/var/lib/docker/volumes/${Source}/_data`, Destination: mount.Target, RW: !mount.ReadOnly });
    } else Mounts.push({ Type: "bind", Source, Destination: mount.Target, RW: !mount.ReadOnly });
  }
  for (const place of Object.keys(image.Volumes ?? {})) {
    if (Mounts.some((one) => one.Destination === place)) continue;
    const Name = newId();
    state.volumes[Name] = { Name, Labels: {} };
    mkdirSync(volumeDir(Name, dir), { recursive: true });
    Mounts.push({ Type: "volume", Name, Source: `/var/lib/docker/volumes/${Name}/_data`, Destination: place, RW: true });
  }
  const Id = newId();
  state.containers[Id] = {
    Id, Name: `/${name}`, Created: new Date().toISOString(), Image: imageId(found[0]), Mounts, HostConfig: { PortBindings: {}, ...body.HostConfig }, SizeRw: image.sizeRw ?? 0,
    Config: { ...body, Image: body.Image, Env: [...(image.Env ?? []), ...(body.Env ?? [])], Volumes: image.Volumes ?? null, ExposedPorts: image.ExposedPorts ?? {}, HostConfig: undefined },
    State: { Status: "created", Running: false, Paused: false, ExitCode: 0, StartedAt: "0001-01-01T00:00:00Z", FinishedAt: "0001-01-01T00:00:00Z" }, log: [],
  };
  return [201, { Id, Warnings: [] }];
}

const folderAt = (one, path) => {
  const mount = one.Mounts.filter((own) => path === own.Destination || path.startsWith(`${own.Destination}/`)).sort((a, b) => b.Destination.length - a.Destination.length)[0];
  if (!mount) return null;
  return join(mount.Type === "volume" ? volumeDir(mount.Name) : mount.Source, path.slice(mount.Destination.length));
};
/** What `sh` calls `/vstack/from/*`. */
const foldersIn = (one, place) => one.Mounts.map((mount) => mount.Destination).filter((path) => path.startsWith(`${place}/`)).sort();
const sizeOf = (path) => (statSync(path).isDirectory() ? readdirSync(path).reduce((sum, name) => sum + sizeOf(join(path, name)), 0) : statSync(path).size);

/** What a container that only runs a line of `sh` does: vstack measures and copies with one. */
function runLine(one, script) {
  const slow = Number(readText(join(DIR, "slow-copy")) || 0);
  if (existsSync(join(DIR, "no-shell"))) return [127, 'exec: "sh": executable file not found in $PATH'];
  let out = "";
  for (const line of script.split(/\n|;|&&/)) {
    const words = line.trim().split(/\s+/);
    const each = /^for i in (.*)\/\*$/.exec(line.trim());
    if (each) {
      for (let waited = 0; waited < Number(readText(join(DIR, "slow-size")) || 0) && alive(one.pid ?? process.pid); waited += 50) pause(50);
      for (const path of foldersIn(one, each[1])) {
        const own = folderAt(one, path);
        out += statSync(own).isDirectory() ? `${Math.ceil(sizeOf(own) / 1024) + Number(readText(join(DIR, "more-kb")) || 0)}\t${path}\n` : `file ${path}\n`;
      }
    }
    if (words[0] === "df") out += `Filesystem 1024-blocks Used Available Capacity Mounted on\noverlay 100000000 1 ${readText(join(DIR, "free-kb")) || "90000000"} 1% /\n`;
    if (words[0] === "cp") {
      for (let waited = 0; waited < slow && alive(one.pid ?? process.pid); waited += 50) pause(50);
      if (existsSync(join(DIR, "copy-fails"))) return [1, "cp: write error: No space left on device"];
      cpSync(folderAt(one, words[2].replace(/\/\.$/, "")), folderAt(one, words[3]), { recursive: true });
    }
  }
  return [0, out];
}
function readText(path) { try { return readFileSync(path, "utf8").trim(); } catch { return ""; } }

function startContainer(id) {
  const one = change((state) => { const own = settle(containerOf(state, id)); if (own.State.Running) return null; own.State = { ...own.State, Status: "running", Running: true, Paused: false, ExitCode: 0, StartedAt: new Date().toISOString() }; own.pid = 0; return own; });
  if (one === null) return [304, ""];
  const taken = portsOf(one).find((port) => Object.values(readDocker().containers).some((other) => other.Id !== one.Id && settle(other).State.Running && portsOf(other).some((own) => own.PublicPort === port.PublicPort)));
  if (taken) {
    change((state) => { state.containers[one.Id].State = { ...one.State, Running: false, Status: "created", ExitCode: 128 }; });
    return [500, { message: `driver failed programming external connectivity: Bind for 0.0.0.0:${taken.PublicPort} failed: port is already allocated` }];
  }
  writeFileSync(join(DIR, `start-${one.Id}`), "");
  while (existsSync(join(DIR, `start-${one.Id}`))) pause(10);
  return [204, ""];
}

/** Its containers cannot be children of who starts them, who may end first: they are of this one, which a test keeps. */
export const dockerDaemon = (dir) => spawn(process.execPath, [fileURLToPath(import.meta.url), "--daemon"], { env: { ...process.env, VSTACK_FAKE_DOCKER_DIR: dir }, stdio: ["pipe", "ignore", "inherit"], windowsHide: true });
function keepContainers() {
  const running = new Set();
  const end = () => { for (const child of running) child.kill(); process.exit(0); };
  process.stdin.on("end", end).on("error", end).resume();
  setInterval(() => {
    for (const name of readdirSync(DIR).filter((one) => one.startsWith("start-"))) {
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url), "--run", name.slice(6)], { stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
      running.add(child);
      child.on("exit", () => running.delete(child));
      change((state) => { const own = state.containers[name.slice(6)]; if (own) own.pid = child.pid; });
      rmSync(join(DIR, name), { force: true });
    }
  }, 20);
}

function stopContainer(id) {
  return change((state) => {
    const one = containerOf(state, id);
    if (!one) return [404, { message: `No such container: ${id}` }];
    settle(one);
    if (!one.State.Running) return [304, ""];
    if (one.pid) { try { process.kill(one.pid); } catch { /* it had ended */ } }
    // Its port is free once it is gone, which takes a while on a busy computer.
    for (let waited = 0; one.pid && alive(one.pid) && waited < 5000; waited += 20) pause(20);
    rmSync(pausedFile(one.Id), { force: true });
    one.State = { ...one.State, Running: false, Paused: false, Status: "exited", ExitCode: 0, FinishedAt: new Date().toISOString() };
    return [204, ""];
  });
}

/** What each question of vstack gets: a status and a body. */
async function answer(method, url, body) {
  const at = new URL(url, "http://docker");
  const path = decodeURIComponent(at.pathname);
  const asked = (pattern) => pattern.exec(path);
  const filters = JSON.parse(at.searchParams.get("filters") ?? "{}");
  let found;
  if (path === "/version") return [200, { Version: "29.1.3", ApiVersion: "1.52" }];
  if (path === "/containers/json") {
    const fits = (one) => (filters.label ?? []).every((label) => { const [key, value] = label.split("="); const own = one.Labels[key]; return own !== undefined && (value === undefined || own === value); });
    return [200, Object.values(readDocker().containers).map(listed).filter(fits)];
  }
  if (path === "/containers/create") return change((state) => makeContainer(state, at.searchParams.get("name"), JSON.parse(body)));
  if ((found = asked(/^\/containers\/([^/]+)\/(\w+)$/)) !== null) {
    const [, id, what] = found;
    const one = containerOf(readDocker(), id);
    if (!one) return [404, { message: `No such container: ${id}` }];
    settle(one);
    if (what === "json") return [200, { ...one, State: { ...one.State, Status: one.State.Paused ? "paused" : one.State.Status }, log: undefined, pid: undefined }];
    if (what === "start") return startContainer(id);
    if (what === "stop") return stopContainer(id);
    if (what === "restart") { stopContainer(id); return startContainer(id); }
    if (what === "pause" || what === "unpause") {
      return change((state) => {
        const own = settle(containerOf(state, id));
        if (what === "pause" ? own.State.Paused || !own.State.Running : !own.State.Paused) return [409, { message: `Container ${own.Id} is ${own.State.Paused ? "already" : "not"} paused` }];
        own.State.Paused = what === "pause";
        if (own.State.Paused) writeFileSync(pausedFile(own.Id), ""); else rmSync(pausedFile(own.Id), { force: true });
        own.pauses = [...(own.pauses ?? []), `${what} ${Date.now()}`];
        return [204, ""];
      });
    }
    if (what === "wait") {
      for (;;) {
        const now = containerOf(readDocker(), id);
        if (!now) return [404, { message: "gone" }];
        if (!settle(now).State.Running) return [200, { StatusCode: now.State.ExitCode }];
        await new Promise((done) => setTimeout(done, 20));
      }
    }
    if (what === "stats") return [200, one.State.Running ? { memory_stats: { usage: 40 * 1024 * 1024, stats: { inactive_file: 8 * 1024 * 1024 } } } : { memory_stats: {} }];
    if (what === "logs") {
      const tail = Number(at.searchParams.get("tail")) || one.log.length;
      const since = Number(at.searchParams.get("since") ?? 0) * 1000;
      const lines = one.log.filter((own) => Date.parse(own.at) > since).slice(-tail);
      return [200, Buffer.concat(lines.map((own) => { const text = Buffer.from(`${own.at} ${own.text}\n`); const head = Buffer.alloc(8); head[0] = own.stderr ? 2 : 1; head.writeUInt32BE(text.length, 4); return Buffer.concat([head, text]); }))];
    }
    if (what === "exec") return change((state) => { state.execs = { ...state.execs, [newId()]: { id, Cmd: JSON.parse(body).Cmd } }; return [201, { Id: Object.keys(state.execs).at(-1) }]; });
    if (what === "archive") {
      const inside = folderAt(one, at.searchParams.get("path"));
      if (inside === null || !existsSync(inside)) return [404, { message: "Could not find the file" }];
      return [200, "", { "X-Docker-Container-Path-Stat": Buffer.from(JSON.stringify({ name: "x", size: 1, mode: statSync(inside).isDirectory() ? 2147484141 : 420 })).toString("base64") }];
    }
  }
  if ((found = asked(/^\/exec\/([^/]+)\/start$/)) !== null) {
    const { id, Cmd } = readDocker().execs[found[1]];
    const text = Buffer.from(runLine(containerOf(readDocker(), id), Cmd.join(" "))[1]);
    const head = Buffer.alloc(8);
    head[0] = 1;
    head.writeUInt32BE(text.length, 4);
    return [200, Buffer.concat([head, text]), { hijacked: true }];
  }
  if (method === "DELETE" && (found = asked(/^\/containers\/([^/]+)$/)) !== null) {
    if (!containerOf(readDocker(), found[1])) return [404, { message: "No such container" }];
    stopContainer(found[1]);
    return change((state) => {
      const own = containerOf(state, found[1]);
      delete state.containers[own.Id];
      // Those without a name go with it.
      for (const { Name } of own.Mounts) if (/^[0-9a-f]{64}$/.test(Name ?? "")) { delete state.volumes[Name]; rmSync(volumeDir(Name), { recursive: true, force: true }); }
      return [204, ""];
    });
  }
  if (path === "/volumes/create") {
    const { Name, Labels } = JSON.parse(body);
    mkdirSync(volumeDir(Name), { recursive: true });
    return change((state) => { state.volumes[Name] ??= { Name, Labels: Labels ?? {} }; return [201, state.volumes[Name]]; });
  }
  if ((found = asked(/^\/volumes\/([^/]+)$/)) !== null) {
    const own = readDocker().volumes[found[1]];
    if (!own) return [404, { message: `get ${found[1]}: no such volume` }];
    if (method !== "DELETE") return [200, own];
    if (Object.values(readDocker().containers).some((one) => one.Mounts.some((mount) => mount.Name === found[1]))) return [409, { message: "volume is in use" }];
    rmSync(volumeDir(found[1]), { recursive: true, force: true });
    return change((state) => { delete state.volumes[found[1]]; return [204, ""]; });
  }
  if ((found = asked(/^\/images\/(.+)\/json$/)) !== null) {
    const own = imageOf(readDocker(), found[1]);
    return own && !own[1].away ? [200, { Id: imageId(own[0]), RepoTags: [own[0]], RepoDigests: [`${own[0].split(":")[0]}@${imageId(own[0])}`], Size: 1000, Config: own[1] }] : [404, { message: `No such image: ${found[1]}` }];
  }
  if (path === "/images/create") {
    const name = [at.searchParams.get("fromImage"), at.searchParams.get("tag")].filter(Boolean).join(":");
    const own = imageOf(readDocker(), name);
    if (!own) return [404, { message: `pull access denied for ${name}, repository does not exist or may require 'docker login'` }];
    const steps = [0, 1, 2, 3, 4].map((i) => ({ id: "a1", status: "Downloading", progressDetail: { current: i * 5_000_000, total: 20_000_000 } }));
    change((state) => { delete state.images[own[0]].away; });
    return [200, null, { stream: [{ status: `Pulling from ${name}`, id: "latest" }, { id: "a1", status: "Pulling fs layer" }, ...steps, { id: "a1", status: "Pull complete" }], every: Number(readText(join(DIR, "slow-pull")) || 0) }];
  }
  return [404, { message: `page not found: ${method} ${url}` }];
}

const chunk = (bytes) => { process.stdout.write(`${bytes.length.toString(16)}\r\n`); process.stdout.write(bytes); process.stdout.write("\r\n"); };

async function dial() {
  let left = Buffer.alloc(0);
  for await (const piece of process.stdin) {
    left = Buffer.concat([left, piece]);
    for (;;) {
      const end = left.indexOf("\r\n\r\n");
      if (end < 0) break;
      const head = left.subarray(0, end).toString();
      const size = Number(/content-length: (\d+)/i.exec(head)?.[1] ?? 0);
      if (left.length < end + 4 + size) break;
      const body = left.subarray(end + 4, end + 4 + size).toString();
      left = left.subarray(end + 4 + size);
      const [method, url] = head.split(" ");
      // The connection breaks once, with Docker still there.
      if (existsSync(join(DIR, "hang-up"))) { rmSync(join(DIR, "hang-up"), { force: true }); process.exit(1); }
      if (process.env.VSTACK_FAKE_DOCKER_LOG) writeFileSync(process.env.VSTACK_FAKE_DOCKER_LOG, `${method} ${url}\n`, { flag: "a" });
      let said;
      try { said = await answer(method, url, body); } catch (e) { said = [500, { message: String(e.stack) }]; }
      const [status, data, more = {}] = said;
      if (more.stream) {
        process.stdout.write(`HTTP/1.1 ${status} OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n`);
        for (const one of more.stream) { chunk(Buffer.from(`${JSON.stringify(one)}\r\n`)); if (more.every) await new Promise((done) => setTimeout(done, more.every)); }
        process.stdout.write("0\r\n\r\n");
        continue;
      }
      const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data === "" ? "" : JSON.stringify(data));
      if (more.hijacked) { process.stdout.write("HTTP/1.1 200 OK\r\nContent-Type: application/vnd.docker.raw-stream\r\n\r\n"); process.stdout.write(bytes, () => process.exit(0)); return; }
      const extra = Object.entries(more).map(([key, value]) => `${key}: ${value}\r\n`).join("");
      if (status === 204 || status === 304) process.stdout.write(`HTTP/1.1 ${status} OK\r\n${extra}\r\n`);
      else if (bytes.length > 2000) { process.stdout.write(`HTTP/1.1 ${status} OK\r\n${extra}Transfer-Encoding: chunked\r\n\r\n`); for (let i = 0; i < bytes.length; i += 1000) chunk(bytes.subarray(i, i + 1000)); process.stdout.write("0\r\n\r\n"); }
      else { process.stdout.write(`HTTP/1.1 ${status} OK\r\n${extra}Content-Length: ${bytes.length}\r\n\r\n`); if (method !== "HEAD") process.stdout.write(bytes); }
    }
  }
}

/** The program of a container, until it is stopped or its order `end` comes. */
function run(id) {
  const one = containerOf(readDocker(), id);
  const say = (text, stderr = false) => change((state) => { state.containers[one.Id]?.log.push({ at: new Date().toISOString().replace("Z", "000000Z"), text, stderr }); });
  const finish = (code) => { change((state) => { const own = state.containers[one.Id]; if (own) own.State = { ...own.State, Running: false, Status: "exited", ExitCode: code, FinishedAt: new Date().toISOString() }; }); process.exit(0); };
  if ((one.Config.Entrypoint ?? [])[0] === "sh") {
    const [code, text] = runLine({ ...one, pid: process.pid }, [...one.Config.Entrypoint, ...(one.Config.Cmd ?? [])].slice(2).join(" "));
    for (const line of text.split("\n")) if (line !== "") say(line, code !== 0);
    return finish(code);
  }
  const image = imageOf(readDocker(), one.Config.Image)[1];
  if (image.fails) { for (const line of image.fails) say(line, true); return finish(1); }
  const env = Object.fromEntries(one.Config.Env.map((own) => [own.slice(0, own.indexOf("=")), own.slice(own.indexOf("=") + 1)]));
  const book = image.database ? join(folderAt(one, "/data"), "book.json") : "";
  if (book && !existsSync(book)) writeFileSync(book, JSON.stringify({ user: env.DB_USER, password: env.DB_PASSWORD, name: env.DB_NAME, rows: [] }));
  const waitPaused = async () => { while (existsSync(pausedFile(one.Id))) await new Promise((done) => setTimeout(done, 20)); };
  const attend = (socket) => {
    socket.on("error", () => {});
    if (!image.database) return;
    socket.write("harbourdb 1\n");
    let left = "";
    socket.on("data", async (data) => {
      left += data;
      while (left.includes("\n")) {
        const line = left.slice(0, left.indexOf("\n"));
        left = left.slice(left.indexOf("\n") + 1);
        await waitPaused();
        const ask = JSON.parse(line);
        const now = JSON.parse(readFileSync(book, "utf8"));
        const fits = ask.user === now.user && ask.password === now.password && ask.database === now.name;
        if (fits && ask.op === "add") { now.rows.push(ask.row); writeFileSync(book, JSON.stringify(now)); }
        if (fits && ask.op === "crash") { say("Out of memory, ending", true); return finish(137); }
        socket.write(`${JSON.stringify(fits ? { rows: now.rows } : { error: `access denied for ${ask.user}` })}\n`);
      }
    });
  };
  const wait = Number(readText(join(DIR, "slow-start")) || 0);
  setTimeout(() => {
    say(image.database ? "ready for connections" : "Ready to accept connections tcp");
    for (const port of portsOf(one)) createServer(attend).listen(port.PublicPort, port.IP === "0.0.0.0" ? undefined : port.IP);
    setInterval(() => {}, 60_000);
  }, wait);
}

/** `docker` and `wsl` as vstack calls them. */
async function main([name, ...args]) {
  if (process.env.VSTACK_FAKE_DOCKER_LOG) writeFileSync(process.env.VSTACK_FAKE_DOCKER_LOG, `$ ${name} ${args.join(" ")}\n`, { flag: "a" });
  if (name === "wsl") {
    const distros = readText(join(DIR, "distros")).split("\n").filter(Boolean).map((line) => line.split(" "));
    if (args[0] === "--list") { process.stdout.write(distros.filter(([, state]) => !args.includes("--running") || state === "on").map(([own]) => `${own}\r\n`).join("")); return 0; }
    const own = args[args.indexOf("-d") + 1];
    const words = args.slice(args.indexOf("--exec") + 1);
    if (!distros.some(([one]) => one === own)) { process.stderr.write("There is no distribution with the supplied name.\n"); return 1; }
    writeFileSync(join(DIR, "distros"), distros.map(([one, state]) => `${one} ${one === own ? "on" : state}`).join("\n"));
    if (args.includes("-u")) { rmSync(join(DIR, "off"), { force: true }); return 0; }
    if (args.includes("--cd")) process.chdir(args[args.indexOf("--cd") + 1]);
    process.env.VSTACK_FAKE_WSL = "1";
    if (words[0] !== "docker") return 0;
    args = words.slice(1);
  }
  const command = args.join(" ");
  if (command === "desktop version") return existsSync(join(DIR, "no-desktop")) ? 1 : 0;
  if (command === "desktop start") { rmSync(join(DIR, "off"), { force: true }); return 0; }
  if (existsSync(join(DIR, "off"))) { process.stderr.write("Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?\n"); return 1; }
  if (["start", "stop", "pause", "unpause"].includes(args[0])) { await answer("POST", `/containers/${args[1]}/${args[0]}`, ""); return 0; }
  if (args[0] === "pull") {
    const own = imageOf(readDocker(), args.at(-1));
    const pieces = own ? ["a1", "b2", "c3"] : [];
    for (const piece of pieces) process.stdout.write(`${piece}: Pulling fs layer\n`);
    for (const piece of [...pieces.slice(1), ""]) {
      if (piece) process.stdout.write(`${piece}: Download complete\n`);
      for (let waited = 0; waited < Number(readText(join(DIR, "slow-pull")) || 0) / (pieces.length || 1); waited += 50) pause(50);
    }
    if (!own) { process.stderr.write(`Error response from daemon: pull access denied for ${args.at(-1)}, repository does not exist or may require 'docker login'\n`); return 1; }
    change((state) => { delete state.images[own[0]].away; });
    return 0;
  }
  if (command === "system dial-stdio") { await dial(); return 0; }
  if (args[0] === "compose") return (await import("./fake-compose.mjs")).compose(args.slice(1), { answer, change, readDocker, containerOf });
  process.stderr.write(`unexpected: ${command}\n`);
  return 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--run") run(process.argv[3]);
  else if (process.argv[2] === "--daemon") keepContainers();
  else process.exitCode = await main(process.argv.slice(2));
}
