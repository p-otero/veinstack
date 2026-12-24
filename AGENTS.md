# VeinStack: agent instructions

Read [`README.md`](README.md) for what it is, [`docs/architecture.md`](docs/architecture.md) for how it fits together
and [`docs/development.md`](docs/development.md) for how to build, test and avoid the traps of Blood.

- Everything is written in Blood. Node only builds and checks the page; Python only packs the program.
- Never touch the real `~/.nf`, `~/.t3` or `~/.pi`, nor the board on port 4646. A test takes a temporary `NF_HOME`, a
  temporary `LOCALAPPDATA` and a port of its own. T3 Code and Pi are read-only. Tailscale is always the fake one.
- Invented data in fixtures: no real names, paths or texts.
- Comments only for what the code cannot say. No helper dumping grounds, no abstraction without a second real use.
- Generic components go in `src/kit`, which names nothing else of `nf.*`. Texts, colours, corners and density come from
  whoever uses them and from the theme.
- An unknown number is `null` or `—`, never `0`.
- One logical change per commit, authored by the repository identity and without attribution lines. Do not push, open
  pull requests or publish releases without approval.
