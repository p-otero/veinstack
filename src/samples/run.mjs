// node src/samples/run.mjs FOLDER web|desktop : builds a host that shows the samples and not the board.
import { execFileSync } from "node:child_process"
import { copyFileSync, cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../..", import.meta.url))
const folder = resolve(process.argv[2])
const host = process.argv[3]
const [compiler, ...before] = (process.env.BLOOD ?? "blood").split("|")
const blood = (...args) => execFileSync(compiler, [...before, ...args], { cwd: folder, stdio: "inherit" })

mkdirSync(folder, { recursive: true })
for (const name of ["src", "workspace.blood", "package.lock"]) cpSync(join(root, name), join(folder, name), { recursive: true })
for (const name of readdirSync(join(folder, "src", host)).filter((file) => file.endsWith(".blood"))) {
  const file = join(folder, "src", host, name)
  writeFileSync(file, readFileSync(file, "utf8").replaceAll("vstack.page.draw(", "vstack.samples.draw(").replaceAll("vstack.page.draw,", "vstack.samples.draw,")
    .replaceAll("vstack.page.on(", "vstack.samples.on(").replaceAll("vstack.page.on)", "vstack.samples.on)")
    .replace('Dep { name: "vstack.page"', 'Dep { name: "vstack.samples", source: .Path { path: "../samples" }, allow_ffi: true }\n        Dep { name: "vstack.page"'))
}
blood("pkg", "lock")
if (host === "web") {
  const page = join(folder, "page")
  mkdirSync(join(page, "pictures"), { recursive: true })
  blood("build", "vstack.web", "--cdylib", "--target", "wasm32-unknown-unknown", "-o", join(page, "surface.wasm"))
  execFileSync(process.execPath, [join(folder, "src/web/build.mjs"), page, "--keep-wasm"], { stdio: "inherit" })
  for (const name of readdirSync(join(root, "src/samples/pictures"))) copyFileSync(join(root, "src/samples/pictures", name), join(page, "pictures", name))
} else blood("build", "vstack.desktop.dev.main", "--release", "-o", join(folder, "samples.exe"))
