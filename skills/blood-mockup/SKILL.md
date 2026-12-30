---
name: blood-mockup
description: Builds a throwaway native Blood UI mockup from VeinStack's real vstack.kit and vstack.page components, renders headless PNGs across named states, dark/light themes, and desktop/phone viewports via ui.app.Runner.open_headless, optionally opens a live native desktop window, and presents every rendered PNG as an image in the reply. Use whenever proposing, previewing, or reviewing a Blood/VeinStack screen, dialog, panel, or layout change.
---

# Build a Blood mockup

A Blood mockup is a throwaway proposal of a VeinStack screen or dialog in `.mockups/<name>/`, composed from the project's **real** `vstack.kit.*` and `vstack.page.*` components, real theme tokens (`vstack.kit.theme.Theme`), real icons (`vstack.kit.icon`), and real project fonts — rendered through the native Blood renderer (`ui.app.Runner.open_headless`) into PNGs and optionally opened live in a native desktop window.

Never hand-write synthetic HTML/CSS mockups for Blood/VeinStack screens.

## Commands

Run from the VeinStack repository root (using either `vstack mockup` or `blood run vstack.mockup.dev.main --`):

- `vstack mockup inspect [names...] [--packages <dirs>] [--json]`
  Scans the project's Blood UI packages (default `src/kit` and `src/page`, or a standalone package root). Without names, prints a compact index of packages, fonts, themes, viewports, namespaces, and exported symbol names. With names (e.g. `vstack mockup inspect controls dialog`, `vstack mockup inspect vstack.kit.theme`, `vstack mockup inspect Button`), prints exact compact public signatures (`pub fn`, `pub struct`, `pub enum`, `pub trait`, `pub const`). **Run `vstack mockup inspect` instead of opening component sources.**
- `vstack mockup validate <name> [--state <s|all>] [--scheme dark|light|all] [--size 1440x900,390x844] [--gallery]`
  Runs static checks (`namespace mockup`, `no-network`, `no-synthetic-html`, `gaps.json` validation), typechecks the mockup with `blood check` against real `vstack.kit` and `vstack.page`, and renders real native PNGs.
- `vstack mockup build <name> [--state <s|all>] [--scheme dark|light|all] [--size 1440x900,390x844] [--gallery]`
  Same as `validate`, rendering `out-<state>-<scheme>-<WxH>.png` per combination and writing `manifest.json`.
- `vstack mockup open <name> [--state <s>] [--scheme dark|light] [--size 1440x900]`
  Opens the mockup in a real native Blood desktop window with a floating switcher bar to test states, dark/light theme, desktop/phone size, hover tooltips, clicks, and keyboard focus live.
- `vstack mockup gallery [--dir <path>] [--json]`
  Generates `.mockups/gallery.html` grouping every rendered PNG by screen, state, theme, and viewport, and prints one line per screenshot plus the summary count.
- `vstack mockup clean [<name>]`
  Removes `.mockups/<name>/`, or the entire `.mockups/` directory when no name is given.

Every command writes `.mockups/.gitignore` containing `*` automatically so mockups stay untracked. Never edit the repository's `.gitignore` for mockups.

## The four levels

Use the first level that expresses the design, and never skip one:

1. **Generic components in `vstack.kit.*`**: buttons, icon buttons, pills, toggles, search, prose, scroller, select, lists, entry fields, bars, log viewer, QR, and `vstack.kit.theme.Theme` + `vstack.kit.icon`. Always pull colors, radii, spacing, and typography from `s.theme()` (`t.page`, `t.card`, `t.ink`, `t.quiet`, `t.edge`, `t.tint(...)`, `t.shape.*`, `t.space.*`) — never hardcode raw colors.
2. **App components in `vstack.page.*`**: `vstack.page.dialog`, `vstack.page.tabs`, `vstack.page.facts`, `vstack.page.table`, `vstack.page.rows`, `vstack.page.marks`, `vstack.page.shell`, etc.
3. **Composition in `.mockups/<name>/parts/*.blood`**: compose level 1 and 2 pieces into proposed local parts for this mockup. Keep `screen.blood` presentational and offline (fixture data in `fixtures.blood`; no `std.sys.Net`, no `http.ClientFetch`, no real `~/.veinstack` data).
4. **A gap in `.mockups/<name>/gaps.json` — never synthetic HTML or raw hacks.** If `vstack.kit` and `vstack.page` cannot express a needed primitive, record it in `.mockups/<name>/gaps.json` and leave that piece out so the review sees the exact cost:

   ```json
   [
     {
       "component": "vstack.page.dialog",
       "missing": "a maximize toggle button in the dialog header",
       "reason": "dialog.Frame currently supports only fixed wide presets"
     }
   ]
   ```

If a component in `src/kit/` or `src/page/` cannot do what the proposal needs, adapt the mockup or record a gap — do not modify `src/kit/` or `src/page/` just for a throwaway mockup.

## File contract

Create `.mockups/<name>/screen.blood` (plus optional `fixtures.blood`, `parts/*.blood`, and `gaps.json`):

```blood
namespace mockup

/// Named states to render (letters, digits, - or _).
pub fn states() -> Vec<str> {
    ["default", "empty", "error"]
}

/// Configures `vstack.page.State` for each named state.
pub fn setup(state_name: str, mut s: vstack.page.State) {
    let _ = state_name
    let _ = s
}

/// Draws the screen with real `vstack.kit.*` and `vstack.page.*` components.
pub fn draw(state_name: str, s: vstack.page.State, mut v: ui.View<vstack.page.Msg>) {
    let t = s.theme()
    let p = t.space.surface_pad
    let pad = ui.Insets { left: p, right: p, top: p, bottom: p }
    v.col("root", ui.Box { w: .Fill, h: .Fill, pad, gap: t.space.group, style: v.style(ui.Style { bg: .Some(t.page) }) }) { mut v =>
        vstack.kit.controls.line(mut v, "title", "Proposed screen — $state_name", t.space.title.size, vstack.kit.metrics.SEMIBOLD, t.ink, t.space.title.line)
    }
}
```

## The loop

1. **Inspect** available components first with `vstack mockup inspect` (then `vstack mockup inspect controls dialog theme` for exact signatures) — read `inspect` output instead of opening component source files.
2. **Write** `.mockups/<name>/screen.blood` (and optional `fixtures.blood`, `parts/*.blood`, `gaps.json`).
3. **Validate and render** with `vstack mockup validate <name> --gallery` (or `blood run vstack.mockup.dev.main -- validate <name> --gallery`). Fix any static rule or `blood check` type errors until it prints `ok <name> ...`.
4. **Inspect** the rendered PNGs yourself before presenting them.
5. **Optionally preview live** with `vstack mockup open <name>` so the person can click through states, themes, and desktop/phone sizes interactively.
6. **Run `vstack mockup gallery`** to confirm the exact screenshot list and count.
7. **Present every rendered PNG** in your reply (below), plus any recorded gaps.

## Present every screen

This step is mandatory and finishes every mockup task. The person must see every rendered PNG directly in your reply — never only describe, name, or link a screenshot they have not seen.

1. Run `vstack mockup gallery` and read its list of screenshots and total count (`gallery .mockups/gallery.html  <N> screenshots: ...`).
2. In your reply, under a heading per screen, embed every rendered PNG as a Markdown image with its absolute path and descriptive alt text (`<screen>, <state> state, <theme> theme, <viewport>`):

   ```markdown
   ### media-viewer

   ![media-viewer, default state, dark theme, 1440x900](/abs/path/.mockups/media-viewer/out-default-dark-1440x900.png)
   ```

3. Mention `.mockups/gallery.html` so the person can browse all variants together, and offer `vstack mockup open <name>` for live interactive testing.
4. Count the embedded images in your reply: the count must match the total in the `gallery` summary line.
5. When relaying another agent's mockups, preserve every image in your reply — never collapse screenshots into prose. A VeinStack coordinator does not: it gives the count, the link to the task's review, where they all are, and at most three that decide something.
