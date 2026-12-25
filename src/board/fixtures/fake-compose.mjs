// The `docker compose` of the Docker for tests: `config`, with its `--hash` and its JSON, and `up`. It reads what its tests
// write of YAML, and gives its containers the labels that a real one does.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

class Wrong extends Error {}

const scalar = (text) => {
  const own = text.trim();
  if (/^".*"$/.test(own)) return JSON.parse(own);
  if (/^'.*'$/.test(own)) return own.slice(1, -1).replaceAll("''", "'");
  if (own.startsWith("[") || own.startsWith("{")) return flow(own);
  if (own === "" || own === "null" || own === "~") return null;
  if (own === "true" || own === "false") return own === "true";
  return /^-?\d+$/.test(own) ? Number(own) : own;
};
/** The pieces of `[a, b]` or `{a: b}`, without cutting what is inside another one. */
function flow(text) {
  const pieces = [];
  let depth = 0, quote = "", from = 1;
  for (let i = 1; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) quote = ""; continue; }
    if (c === '"' || c === "'") quote = c;
    else if ("[{".includes(c)) depth++;
    else if (depth === 0 && (c === "," || i === text.length - 1)) { if (text.slice(from, i).trim()) pieces.push(text.slice(from, i)); from = i + 1; }
    else if ("]}".includes(c)) depth--;
  }
  return text[0] === "[" ? pieces.map(scalar) : Object.fromEntries(pieces.map((one) => { const at = one.indexOf(":"); return [String(scalar(one.slice(0, at))), scalar(one.slice(at + 1))]; }));
}
function parseYaml(text) {
  const lines = text.split(/\r?\n/).map((line) => line.replace(/(^|\s)#.*$/, "")).filter((line) => line.trim() !== "").map((line) => ({ in: line.search(/\S/), text: line.trim() }));
  let at = 0;
  const block = (column) => {
    const list = lines[at].text.startsWith("- ") || lines[at].text === "-";
    const out = list ? [] : {};
    while (at < lines.length && lines[at].in === column && (lines[at].text.startsWith("-") === list || !list)) {
      const { text: line } = lines[at];
      if (list) {
        const rest = line.slice(1).trim();
        if (rest !== "" && /^[\w.-]+:(\s|$)/.test(rest)) { lines[at] = { in: column + 2, text: rest }; out.push(block(column + 2)); } else { at++; out.push(scalar(rest)); }
        continue;
      }
      const found = /^("[^"]+"|[^\s"'[{][^:]*):(?:\s+(.*))?$/.exec(line);
      if (!found) throw new Wrong(`yaml: line ${at + 1}: could not find expected ':'`);
      at++;
      const key = String(scalar(found[1]));
      if (found[2] !== undefined) out[key] = scalar(found[2]);
      else out[key] = at < lines.length && (lines[at].in > column || lines[at].in === column && lines[at].text.startsWith("- ")) ? block(lines[at].in) : null;
    }
    return out;
  };
  return lines.length === 0 ? {} : block(lines[0].in);
}

const envPairs = (file) => Object.fromEntries(readFileSync(file, "utf8").split(/\r?\n/).filter((line) => /^\w+=/.test(line)).map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).replace(/^(["'])(.*)\1$/, "$2")]));
function filled(value, env, at = "") {
  if (Array.isArray(value)) return value.map((one, i) => filled(one, env, `${at}.[${i}]`));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, own]) => [key, filled(own, env, at ? `${at}.${key}` : key)]));
  if (typeof value !== "string") return value;
  return value.replace(/\$\$|\$\{(\w+)(?:(:?[-?])([^}]*))?\}|\$(\w+)/g, (all, name, sign, other, bare) => {
    if (all === "$$") return "$";
    const own = env[name ?? bare];
    if (own !== undefined && own !== "") return own;
    if (sign?.endsWith("?")) throw new Wrong(`error while interpolating ${at}: required variable ${name} is missing a value: ${other}`);
    if (sign?.endsWith("-")) return other;
    process.stderr.write(`time="2026-01-02T03:04:05Z" level=warning msg="The \\"${name ?? bare}\\" variable is not set. Defaulting to a blank string."\n`);
    return own ?? "";
  });
}

const listed = (value) => (value === null || value === undefined ? [] : Array.isArray(value) ? value : [value]);
const mapped = (value, env) => (Array.isArray(value) ? Object.fromEntries(value.map((one) => (one.includes("=") ? [one.slice(0, one.indexOf("=")), one.slice(one.indexOf("=") + 1)] : [one, env ? env[one] ?? null : ""]))) : Object.fromEntries(Object.entries(value ?? {}).map(([key, own]) => [key, own === null && env ? env[key] ?? null : own === null ? "" : String(own)])));
function joined(under, over) {
  const out = { ...under };
  for (const [key, value] of Object.entries(over)) out[key] = Array.isArray(value) && Array.isArray(out[key]) ? [...out[key], ...value] : value && typeof value === "object" && !Array.isArray(value) && out[key] && typeof out[key] === "object" ? joined(out[key], value) : value;
  return out;
}

const inWsl = () => process.env.VSTACK_FAKE_WSL === "1";
const seenPath = (path) => (inWsl() ? path.replace(/^([A-Za-z]):/, (_, drive) => `/mnt/${drive.toLowerCase()}`).replaceAll("\\", "/") : path);

function ownService(raw, folder, env) {
  const out = { ...raw };
  delete out.extends;
  delete out.env_file;
  let base = {};
  if (raw.extends) {
    const { file, service } = typeof raw.extends === "string" ? { service: raw.extends } : raw.extends;
    const from = resolve(folder, file ?? ".");
    base = ownService(filled(parseYaml(readFileSync(from, "utf8")), env).services[service], dirname(from), env);
  }
  const values = {};
  for (const one of listed(raw.env_file)) {
    const file = resolve(folder, one.path ?? one);
    if (!existsSync(file) && one.required !== false) throw new Wrong(`env file ${file} not found`);
    if (existsSync(file)) Object.assign(values, envPairs(file));
  }
  Object.assign(values, mapped(raw.environment, env));
  if (Object.keys(values).length > 0) out.environment = values;
  if (raw.labels) out.labels = mapped(raw.labels);
  if (raw.depends_on) out.depends_on = Array.isArray(raw.depends_on) ? Object.fromEntries(raw.depends_on.map((name) => [name, { condition: "service_started", required: true }])) : raw.depends_on;
  if (raw.ports) out.ports = raw.ports.map((one) => { const parts = String(one).split(":"); const [target, protocol = "tcp"] = parts.pop().split("/"); const published = parts.pop(); return { mode: "ingress", ...(parts.length ? { host_ip: parts.join(":") } : {}), target: Number(target), ...(published ? { published } : {}), protocol }; });
  if (raw.volumes) out.volumes = raw.volumes.map((one) => {
    if (typeof one !== "string") return one;
    const [, source, target, mode] = /^(.*?[^\\/]):(\/[^:]*)(?::(.*))?$/.exec(one) ?? [null, null, one];
    if (source === null) return { type: "volume", target };
    const bind = /^[./~]|^[A-Za-z]:/.test(source);
    return { type: bind ? "bind" : "volume", source: bind ? source.startsWith("/") ? source : seenPath(resolve(folder, source)) : source, target, ...(mode === "ro" ? { read_only: true } : {}) };
  });
  if (raw.build) { const own = typeof raw.build === "string" ? { context: raw.build } : raw.build; out.build = { ...own, context: seenPath(resolve(folder, own.context ?? ".")), dockerfile: own.dockerfile ?? "Dockerfile" }; }
  return joined(base, out);
}

/** The project as `docker compose config` computes it. */
function computed(files) {
  const folder = process.cwd();
  const env = { ...(existsSync(join(folder, ".env")) ? envPairs(join(folder, ".env")) : {}), ...process.env };
  let whole = { services: {} };
  const load = (file, at = dirname(file)) => {
    const raw = filled(parseYaml(readFileSync(file, "utf8")), env);
    for (const one of listed(raw.include)) for (const path of listed(one.path ?? one)) load(resolve(at, path));
    const services = Object.fromEntries(Object.entries(raw.services ?? {}).map(([name, own]) => [name, ownService(own ?? {}, at, env)]));
    const { include: _, ...rest } = raw;
    whole = joined(whole, { ...rest, services });
  };
  for (const file of files) load(resolve(folder, inWsl() ? file.replace(/^\/mnt\/(\w)\//, "$1:/") : file), folder);
  const name = String(whole.name ?? env.COMPOSE_PROJECT_NAME ?? basename(folder).toLowerCase().replace(/[^a-z0-9_-]/g, ""));
  for (const [own, service] of Object.entries(whole.services)) if (!service.image && !service.build) throw new Wrong(`service "${own}" has neither an image nor a build context specified: invalid compose project`);
  return { ...whole, name };
}
const hashOf = (service) => createHash("sha256").update(JSON.stringify({ ...service, depends_on: undefined })).digest("hex");

async function up(project, files, flags, names, { answer, readDocker }) {
  const PROJECT = "com.docker.compose.project", SERVICE = "com.docker.compose.service";
  const order = [];
  const add = (name) => {
    if (order.includes(name)) return;
    const own = project.services[name];
    if (!own) throw new Wrong(`no such service: ${name}`);
    if (!flags.has("--no-deps")) for (const other of Object.keys(own.depends_on ?? {})) add(other);
    order.push(name);
  };
  for (const name of names.length ? names : Object.keys(project.services)) add(name);
  const ask = async (method, url, body) => { const [status, data] = await answer(method, url, body === undefined ? "" : JSON.stringify(body)); if (status >= 400) throw new Wrong(`Error response from daemon: ${data.message}`); return data; };
  const started = [];
  for (const name of order) {
    const own = project.services[name];
    const image = own.image ?? `${project.name}-${name}`;
    let there = Object.values(readDocker().containers).find((one) => one.Config.Labels?.[PROJECT] === project.name && one.Config.Labels[SERVICE] === name);
    let kept = [];
    if (there && !flags.has("--no-recreate") && there.Config.Labels["com.docker.compose.config-hash"] !== hashOf(own)) {
      kept = there.Mounts.filter((one) => one.Type === "volume").map((one) => `${one.Name}:${one.Destination}`);
      process.stderr.write(` Container ${there.Name.slice(1)} Recreate\n`);
      await ask("DELETE", `/containers/${there.Id}?force=true`);
      there = undefined;
    }
    if (!there) {
      if (readDocker().images[image]?.away) await ask("POST", `/images/create?fromImage=${encodeURIComponent(image)}`);
      const Binds = [];
      for (const one of own.volumes ?? []) {
        if (one.type === "bind" || one.source) Binds.push(`${one.type === "bind" ? one.source : `${project.name}_${one.source}`}:${one.target}${one.read_only ? ":ro" : ""}`);
        if (one.type === "volume" && one.source) await ask("POST", "/volumes/create", { Name: `${project.name}_${one.source}`, Labels: { ...mapped(project.volumes?.[one.source]?.labels), [PROJECT]: project.name } });
      }
      for (const one of kept) if (!Binds.some((bind) => bind.split(":").at(-1) === one.split(":").at(-1))) Binds.push(one);
      const PortBindings = Object.fromEntries((own.ports ?? []).map((one) => [`${one.target}/tcp`, [{ HostIp: one.host_ip ?? "", HostPort: one.published ?? "0" }]]));
      const Labels = { ...own.labels, [PROJECT]: project.name, [SERVICE]: name, "com.docker.compose.oneoff": "False", "com.docker.compose.config-hash": hashOf(own), "com.docker.compose.project.working_dir": seenPath(process.cwd()), "com.docker.compose.project.config_files": files.map((file) => seenPath(resolve(file))).join(",") };
      const made = await ask("POST", `/containers/create?name=${project.name}-${name}-1`, { Image: image, Labels, Env: Object.entries(own.environment ?? {}).map(([key, value]) => `${key}=${value ?? ""}`), HostConfig: { Binds, PortBindings } });
      there = { Id: made.Id };
      process.stderr.write(` Container ${project.name}-${name}-1 Created\n`);
    }
    if (flags.has("--no-start")) continue;
    await ask("POST", `/containers/${there.Id}/start`);
    started.push([name, there.Id]);
  }
  if (!flags.has("--wait")) return 0;
  await new Promise((done) => setTimeout(done, 400));
  for (const [name, id] of started) {
    const [, { State }] = await answer("GET", `/containers/${id}/json`, "");
    if (!State.Running) { process.stderr.write(`container ${project.name}-${name}-1 exited (${State.ExitCode})\n`); return 1; }
  }
  return 0;
}

export async function compose(args, tools) {
  if (process.env.VSTACK_FAKE_DOCKER_LOG) writeFileSync(process.env.VSTACK_FAKE_DOCKER_LOG, `compose ${args.join(" ")}\n`, { flag: "a" });
  const files = [];
  while (args[0]?.startsWith("-")) { const flag = args.shift(); const value = args.shift(); if (flag === "-f") files.push(value); }
  if (files.length === 0) files.push("compose.yaml", ...(existsSync("compose.override.yaml") ? ["compose.override.yaml"] : []));
  const [command, ...rest] = args;
  try {
    const project = computed(files);
    if (command === "config" && rest[0] === "--hash") {
      for (const [name, own] of Object.entries(project.services)) process.stdout.write(`${name} ${hashOf(own)}\n`);
      // Somebody who changes a file just after it was looked at.
      const later = join(process.env.VSTACK_FAKE_DOCKER_DIR ?? "", "write-later");
      if (existsSync(later)) { const { file, text } = JSON.parse(readFileSync(later, "utf8")); rmSync(later); writeFileSync(file, text); }
    }
    else if (command === "config" && rest.join(" ") === "--format json") process.stdout.write(JSON.stringify(project, null, 2));
    else if (command === "up") return await up(project, files, new Set(rest.filter((one) => one.startsWith("-"))), rest.filter((one, i) => !one.startsWith("-") && rest[i - 1] !== "--wait-timeout"), tools);
    else { process.stderr.write(`unexpected: compose ${command} ${rest.join(" ")}\n`); return 1; }
    return 0;
  } catch (e) {
    if (!(e instanceof Wrong) && e.code !== "ENOENT") throw e;
    process.stderr.write(`${e.message}\n`);
    return 1;
  }
}
