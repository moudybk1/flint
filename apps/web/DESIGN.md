---
name: Flint Protocol
description: Perpetual options that halve instead of expiring, shown as live quantities on squared boxes over indigo-to-porcelain gradients.
colors:
  royal: "#312e81"
  orbit: "#1e1b4b"
  peri: "#6366f1"
  coral: "#fb7185"
  apricot: "#fdba74"
  mist: "#f7f8fc"
  white: "#ffffff"
  line: "#e2e5f3"
  muted: "#5b6082"
  ice: "#c7d2fe"
  haze: "#a5b4fc"
  orbit-line: "#37347a"
  ok: "#0d9488"
  ok-ink: "#0f766e"
  warn: "#f59e0b"
  warn-ink: "#92400e"
  alert: "#e11d48"
  chart-live: "#F4657C"
  chart-unlocked: "#818CF8"
  chart-grid: "#2E2B6E"
  chart-strong: "#E0E7FF"
typography:
  display:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(2.5rem, 4.6vw, 5.5rem)"
    fontWeight: 400
    lineHeight: 1.02
    letterSpacing: "-0.04em"
  headline:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(2.25rem, 4.3vw, 5.25rem)"
    fontWeight: 400
    lineHeight: 1.02
    letterSpacing: "-0.04em"
  subhead:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(1.5rem, 2vw, 2.125rem)"
    fontWeight: 400
    lineHeight: 1.08
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "22px"
    fontWeight: 400
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  figure:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(3rem, 5.4vw, 5.75rem)"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "-0.045em"
  figure-sm:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(1.75rem, 2.5vw, 2.75rem)"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "-0.03em"
  body-lg:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.35
  body:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
  body-sm:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.625
  label:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.08em"
  label-landing:
    fontFamily: "Schibsted Grotesk, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "0.09em"
  num:
    fontFamily: "Azeret Mono, ui-monospace, SF Mono, monospace"
    fontWeight: 400
    letterSpacing: "-0.01em"
    fontFeature: "tabular-nums slashed-zero"
rounded:
  sm: "2px"
  md: "2px"
  lg: "2px"
  xs: "4px"
  full: "9999px"
spacing:
  hairline-gap: "1px"
  cell-y: "12px"
  margin: "16px"
  margin-sm: "20px"
  gutter: "20px"
  panel: "20px"
  section: "96px"
  section-lg: "144px"
components:
  button-spark:
    backgroundColor: "{colors.coral}"
    textColor: "{colors.orbit}"
    rounded: "{rounded.sm}"
    height: "40px"
    padding: "0 16px"
  button-solid:
    backgroundColor: "{colors.royal}"
    textColor: "{colors.white}"
    rounded: "{rounded.sm}"
    height: "40px"
    padding: "0 16px"
  button-solid-hover:
    backgroundColor: "{colors.orbit}"
  button-outline:
    backgroundColor: "{colors.white}"
    textColor: "{colors.orbit}"
    rounded: "{rounded.sm}"
    height: "40px"
    padding: "0 16px"
  button-outline-hover:
    backgroundColor: "{colors.mist}"
  button-ghost:
    textColor: "{colors.royal}"
    rounded: "{rounded.sm}"
    height: "40px"
    padding: "0 16px"
  button-disabled:
    backgroundColor: "{colors.line}"
    textColor: "{colors.muted}"
  chip-ghost-dark:
    backgroundColor: "rgb(255 255 255 / 0.1)"
    textColor: "{colors.white}"
    typography: "{typography.label-landing}"
    height: "32px"
    padding: "0 10px"
  chip-ghost-dark-hover:
    backgroundColor: "rgb(255 255 255 / 0.2)"
  chip-ghost-light:
    backgroundColor: "rgb(30 27 75 / 0.07)"
    textColor: "{colors.orbit}"
    typography: "{typography.label-landing}"
    height: "32px"
    padding: "0 10px"
  chip-ghost-light-hover:
    backgroundColor: "rgb(30 27 75 / 0.14)"
  chip-solid-dark:
    backgroundColor: "{colors.white}"
    textColor: "{colors.orbit}"
    typography: "{typography.label-landing}"
    height: "32px"
    padding: "0 10px"
  chip-solid-dark-hover:
    backgroundColor: "{colors.ice}"
  chip-solid-light:
    backgroundColor: "{colors.orbit}"
    textColor: "{colors.white}"
    typography: "{typography.label-landing}"
    height: "32px"
    padding: "0 10px"
  chip-solid-light-hover:
    backgroundColor: "{colors.royal}"
  arrow-square-spark:
    backgroundColor: "{colors.coral}"
    textColor: "{colors.orbit}"
    size: "32px"
  arrow-square-spark-hover:
    backgroundColor: "{colors.apricot}"
  number-box:
    backgroundColor: "rgb(30 27 75 / 0.08)"
    textColor: "{colors.orbit}"
    typography: "{typography.num}"
    height: "18px"
    padding: "0 6px"
  tag:
    backgroundColor: "rgb(30 27 75 / 0.6)"
    textColor: "{colors.white}"
    padding: "8px 10px"
  badge-neutral:
    backgroundColor: "{colors.mist}"
    textColor: "{colors.muted}"
    height: "24px"
    padding: "0 8px"
  panel:
    backgroundColor: "{colors.white}"
    textColor: "{colors.orbit}"
  field:
    backgroundColor: "{colors.white}"
    textColor: "{colors.orbit}"
    typography: "{typography.num}"
    rounded: "{rounded.sm}"
    height: "44px"
    padding: "0 12px"
  terminal-tab:
    backgroundColor: "rgb(255 255 255 / 0.1)"
    textColor: "{colors.white}"
    typography: "{typography.label}"
    height: "32px"
    padding: "0 12px"
  terminal-tab-hover:
    backgroundColor: "rgb(255 255 255 / 0.2)"
  terminal-tab-active:
    backgroundColor: "{colors.white}"
    textColor: "{colors.orbit}"
    typography: "{typography.label}"
    height: "32px"
    padding: "0 12px"
  segment-active:
    backgroundColor: "{colors.royal}"
    textColor: "{colors.white}"
    rounded: "{rounded.sm}"
    height: "40px"
  chart-card:
    backgroundColor: "{colors.orbit}"
    textColor: "{colors.white}"
    rounded: "{rounded.md}"
    padding: "20px"
---

# Design System: Flint Protocol

## Overview

One object, a body of collateral, is shown halving. The landing page (Persuade) stages it as a chrome instrument rendered in WebGL (the Flint emblem made solid: two orbit rings about a four-point spark) hanging right of the hero copy, with two legend tags carrying its live figures; the trading terminal (Operate) splits the same instrument by job: Deep Orbit carries what is read (the screen's name, its live readouts, the guided demo, the selected series and its charts) and white hairline panels on porcelain carry what is operated (tables, tickets, forms). Both surfaces share the tokens in `src/app/globals.css` and the controls in `src/components/ui.tsx`. The landing page's layout language follows the SharpLink reference named in PRODUCT.md and is stated at the top of `src/components/landing.tsx`: margins that hug the edge, a three-column grid made visible by dotted guides, squared boxes, small caps labels, chip buttons with an arrow square, one machined object that returns down the page, and gradient surfaces that hand over to one another.

The system is indigo and porcelain with no black at all. Warmth is rationed: coral and the coral-to-apricot spark belong to the live claim, the primary action and the 5px square markers; periwinkle belongs to collateral that has unlocked; teal, amber and crimson appear only as state with a text label beside them. Type is Schibsted Grotesk, set light and large for landing headlines, and Azeret Mono, tabular, for small and tabular figures. Density differs by surface on purpose: the landing page reads at 13 to 17px under headlines up to 5.5rem, the terminal works at 13, 14 and 15px.

Motion follows the rule in the landing source: first-paint entrances are CSS; everything tied to scroll is GSAP and exists only when the visitor has not asked for reduced motion. Live figures repaint every frame without re-rendering React.

**Key Characteristics:**
- Full-bleed gradients between Deep Orbit and ice or porcelain on the landing page. In the terminal, a Deep Orbit stage and instrument over flat porcelain and white. Deep Orbit is the darkest value, never black.
- Squared corners: every radius token is 2px, and markers, badges, chips and swatches are unrounded squares.
- Chips, not buttons, on the landing page: a caps label box with an arrow square 1px beside it.
- Dotted devices: column guides, hairline rules, and the dashed edge drawing of the object in the interlude.
- Coral as a 5px square marker, the primary action's arrow square and the live claim.
- Small and tabular figures in Azeret Mono; display-size landing figures in the text face.
- No box shadow on landing surfaces or terminal panels; one tinted shadow for things that float.
- Dense terminal scale (13/14/15px) beside a large, light landing scale.
- Scroll motion that is never required to see content and is absent under reduced motion.

## Colors

Two indigos, one porcelain, one warm spark; state colours are separate and never decorative.

### Primary
- **Coral Spark** (`coral`): the live, still-decaying claim and the primary action. As a solid it fills the 5px square marker (above landing headings, at the corners of the interlude frame, before every terminal panel title), the arrow square of a primary chip, the strike drawn through each refused term, the open FAQ toggle and the centre square of the interlude drawing. It is also the `::selection` background, with Deep Orbit text.
- **Warm Apricot** (`apricot`): the far end of the spark gradient (`linear-gradient(135deg, coral 0%, apricot 100%)`, utility `bg-spark`), the hover fill of the coral arrow square, the pulsing network dot, footer link hover, and the focus outline on indigo surfaces.

### Secondary
- **Royal Indigo** (`royal`): the terminal's solid button and selected trade segment, text links and ghost buttons on white, the hover of a solid chip on a light surface, and the lower stop of the dark gradients.
- **Orbit Periwinkle** (`peri`): unlocked collateral, the focus outline on light surfaces, field focus border and ring, link-underline hover, the input caret, the info toast icon.

### Tertiary
- **Solvency Teal** (`ok`, text `ok-ink`), **Oracle Amber** (`warn`, text `warn-ink`), **Clawback Crimson** (`alert`): state only. The brand value fills status squares and toast icons; text on white uses the darker ink.

### Neutral
- **Deep Orbit** (`orbit`): the darkest surface (terminal header, stage and instruments, interlude, the dark end of every gradient) and the body text colour on light surfaces. At 7%, 8% and 14% alpha it is the ghost chip, number box and figure well on light surfaces; at 20% and 30% alpha it draws dotted guides and rules.
- **Porcelain Mist** (`mist`): page ground in the terminal, the proof section, the light end of the gradients, row hover.
- **White** (`white`): terminal panels, fields, menus, toasts; the solid chip and active tab on indigo. At 55% and 80% alpha with a backdrop blur it is the landing step card and FAQ row; at 10% and 20% alpha it is the ghost chip on indigo.
- **`line`**: every border and divider in the terminal; also the disabled button fill.
- **`muted`**: secondary text on light terminal surfaces.
- **Ice** (`ice`) and **Haze** (`haze`): body and label text on indigo; Haze is also the tint for digits in motion on indigo. Ice is the light stop of the sky, morning and daybreak gradients.
- **`orbit-line`**: table rules inside a terminal instrument.
- **Chart steps** (`chart-live`, `chart-unlocked`, `chart-grid`, `chart-strong`): the `CHART` palette in `src/components/ui.tsx`. Chart axis text is Haze and the chart surface is Deep Orbit.

### Surfaces
Landing sections are gradient utilities in `globals.css`. Gradients that carry text are stepped in fixed lengths so copy lands on a stop it passes contrast against.
- **`bg-dusk`** (hero): Deep Orbit, a periwinkle glow at 30% where the object hangs, and a lit horizon rising from the foot to `--dusk-5`.
- **`bg-sky`** (mechanism): a pale sky dome (`--dusk-2`) over Porcelain Mist.
- **`bg-nightfall`** (safety): the twilight ramp from Porcelain Mist to Royal Indigo over 27rem, then Deep Orbit by 46rem.
- **`bg-daybreak`** (interlude): a Deep Orbit dome over a lit horizon, an elliptical gradient whose outer edge is `--dusk-2`, so the section's whole bottom edge is one colour.
- **`bg-morning`** (writers and buyers): `--dusk-2`, continuing that horizon, to Porcelain Mist over 28rem.
- **`bg-evening`** (footer): the twilight ramp from `--dusk-1` to Royal Indigo over 17rem, then Deep Orbit by 31rem.
- **`bg-panel`** (dark panels set on light sections): Deep Orbit lit from below, to `--dusk-6`. **`bg-panel-lit`** (proof cards) is the same with a brighter glow, to `--dusk-5`. **`bg-night`** (terminal instruments) is flat Deep Orbit with the grain.

**The Twilight Ramp.** Everything between light and dark is one ramp, held as custom properties in `globals.css`: `--dusk-1` `#eaf1fa`, `--dusk-2` `#d2e1f5`, `--dusk-3` `#bbcfef`, `--dusk-4` `#98b1e2`, `--dusk-5` `#7691cf`, `--dusk-6` `#5970b8`, `--dusk-7` `#4353a2`, `--dusk-8` `#353c8e`, then Royal Indigo and Deep Orbit. It was computed in OKLCH: the hue runs from sky blue (254) at the light end to the brand's indigo (275) at the dark end, the way a real dusk does, and chroma is held at or below 0.134, well under Orbit Periwinkle's 0.20, so no band of a gradient reads as neon or as lavender. Dark surfaces stay Deep Orbit; light reaches them as a glow or a horizon, not as a flat stripe. Light surfaces stay Porcelain Mist; the two palest steps are the only tints they take. White text needs `--dusk-6` or darker (4.7:1); Deep Orbit text needs `--dusk-5` or lighter (5.1:1). **The Grain.** Dark and gradient surfaces carry `--grain`, an SVG turbulence tile of white specks at low alpha laid as the top background layer; it stops the long ramps from banding.

Untokenized literals the build reuses: `#8b93ff` (the unlocked swatch beside the object); `#be123c` (alert text on white and on the alert tint); `#eef0ff` (selected table row); `#fff8f4` (current step of the guided demo); `#b9bedd` (scrollbar thumb); and the badge tint pairs listed under Components.

### Named Rules
**The No-Black Rule.** No black, charcoal or near-black anywhere. Deep Orbit is the darkest surface and the darkest text. The one shadow is tinted `rgb(30 27 75 / a)`, never neutral grey.

**The Spark Rule.** Solid coral and the spark gradient mark the live claim, the primary action and the system's small square markers. Coral never fills a panel, a section or a block of text.

**The Chart Step Rule.** Charts on Deep Orbit use `CHART.live` and `CHART.unlocked`, the brand coral and periwinkle snapped to steps validated for that surface. Do not substitute raw `coral` or `peri` in a chart. Chart text uses the text tints, never a series colour.

**The Darker Ink Rule.** State text on white uses `ok-ink` and `warn-ink`; the brand state values are fills only, because they fail contrast as small text. State is never carried by colour alone: every status square has a label.

**The Deep Orbit On Spark Rule.** Text and icons on the spark gradient or solid coral are Deep Orbit (5.9:1 per the source comment), never white.

## Typography

**Display Font:** Schibsted Grotesk (with ui-sans-serif, system-ui, sans-serif)
**Body Font:** Schibsted Grotesk (same stack; `font-feature-settings: "ss01", "cv05"` on body)
**Label/Mono Font:** Azeret Mono 400/500/600 (with ui-monospace, "SF Mono", monospace)

**Character:** One grotesk carries headlines at regular weight with tight negative tracking, UI text, and uppercase micro-labels; a tabular mono carries small figures so they read as instrument readings. Audiowide exists only inside the logo artwork and is never loaded as a font.

### Hierarchy
- **Display** (400, `clamp(2.5rem, 4.6vw, 5.5rem)`, 1.02, -0.04em): the landing hero headline, two lines.
- **Headline** (400, `clamp(2.25rem, 4.3vw, 5.25rem)`, 1.02, -0.04em; constant `H2`): landing section headings. The interlude heading is smaller, `clamp(1.75rem, 3vw, 3.5rem)` at 1.08, with its second sentence at 50% white.
- **Subhead** (400, `clamp(1.5rem, 2vw, 2.125rem)`, 1.08, -0.025em): what replaces each refused term.
- **Title** (400, 22px, tight, -0.02em): mechanism step headings. Proof card titles are 18px; writers and buyers item titles are 15px at 600.
- **Figure** (400, text face, line-height 1): proof card figures at `clamp(3rem, 5.4vw, 5.75rem)`, -0.045em; mechanism stats at `clamp(1.75rem, 2.5vw, 2.75rem)`, -0.03em.
- **Body** (400): landing lead copy 17px at 1.35 to 1.4, capped near 27rem to 34rem; landing supporting copy 15, 14 and 13px at relaxed leading, capped between 32ch and 62ch; terminal tables 14px; terminal secondary text and notices 13px/1.625; hints and badges 12px.
- **Label** (uppercase, line-height 1): two near-identical definitions. The utility `label-caps` (600, 0.6875rem, 0.08em) sets terminal tabs, panel titles, table heads, the network box and the terminal footer. The landing constant `LABEL` (500, 11px, 0.09em) sets chips, section labels, annotation labels and table heads on the landing page. Proof card tags are 10px at 0.08em.
- **Numeral** (utility `num`: Azeret Mono, `tabular-nums slashed-zero`, -0.01em): small and tabular figures, right-aligned in tables and detail rows. Sizes run from 10px axis ticks and number boxes to 24px terminal readouts.

### Named Rules
**The Dense Scale Rule.** The terminal's 13/14/15px scale is intentional. Do not raise it to match the landing page; an operator reads tables here, not paragraphs.

**The Numeral Rule.** Small figures, table figures and terminal readouts use `num`. Display-size figures on the landing page (mechanism stats, proof cards, the footer's two live shares) are set in the text face; the footer's pair is repainted per frame by `Big`. A figure that changes continuously uses `LiveNum`, which splits the string so digits changing more than once a second take a lighter tint (`muted` on light, `haze` on indigo).

**The Verbatim Line Rule.** The approved brand line "Capped downside. Exercise physically — even on weekends." keeps its em dash exactly as written. Brand-kit ledes are not re-punctuated.

**The Balanced Heading Rule.** `h1` to `h3` use `text-wrap: balance`; body copy that would orphan uses `text-pretty`.

## Layout

The landing page has no max-width. Its shell (`SHELL`) is a page margin of 16px, 20px from `sm`, and every section is full bleed. From `lg` the content sits on a three-column grid with a 20px gap, and `Guides` draws that grid as dotted vertical lines behind the section (white, Deep Orbit or Haze depending on the surface); below `lg` everything stacks in one column and the guides are hidden. The header is a fixed, transparent 56px bar.

Sections in order:
- **Header:** logo left, a row of chips right with 1px gaps. A 96px band of backdrop blur with a thin wash of the current tone (Porcelain Mist at 75%, Deep Orbit at 40%) fades out downwards behind it, and its ink flips between white and Deep Orbit according to the last `data-tone` marker to reach the top 36px. Section links hide below `lg`; the launch chip stays.
- **Hero** (`bg-dusk`, at least `max(100svh, 700px)` from `md`): two-line headline at up to 5.75rem, one plain sentence saying what the product is, two 48px chips ("Try the live demo", "How it works") and a line on what the demo costs, all at top left; the object in a square stage centred at 75% of the width and 84% of the viewport height, with two legend tags (a 7px swatch, a caps label, a live figure) placed at fractions of that stage; at the foot, right, a live card naming the demo option, its clock and its price, linking to it on Trade.
- **How it works** (`bg-sky`): the heading over two columns with its paragraph in the third; beneath, a `bg-panel` chart card over two columns (still live, back to the writer, time passed; a radio for the clock; the draggable curves; one sentence with the result for 100 tJQQQ) beside four numbered steps. It fits one laptop viewport.
- **Sides** (Porcelain Mist): the heading and a paragraph in the first column, then one white hairline card each for buyer and writer: an approved line as its title, three rows (pay or lock, get, risk), one live figure and a 48px chip.
- **Guarantees** (`bg-nightfall`): label and heading on the light top of the gradient, then five rows on the dark part, separated by dotted rules, each a struck-through term, its replacement and a paragraph. From `lg` the third column holds the object, sticky at full height: it turns a fifth of a revolution and its coral strip grows by a fifth per row, with a counter chip.
- **Interlude** (`bg-daybreak`): one box with a dotted border and a coral marker on each corner, holding the icon, a heading, a paragraph and one 48px chip beside the object drawn as the dashed lines of its own edges. The horizon under the box carries the page from dark to light.
- **Proof** (`bg-morning`): section label and heading over three linked cards, each a 16:10 indigo gradient block carrying a step line and a display figure, then two boxed tags, a title and an arrow square; beneath them a short text beside a two-column `bg-panel` table of the vaults read from chain.
- **Faq** (Porcelain Mist to `#e0e7ff`): heading in the first column; seven native `<details name="faq">` rows across the other two.
- **Footer** (`bg-evening`): the page closes on what it opened with. A section label ("Still halving") opposite one chip for the live series; that series' two shares at the ends of the page as display figures (`Big`: the text face at `clamp(2rem, 7.2vw, 6.75rem)`, tabular digits, the decimals at 45% white, the point and the sign outside the tabular set because this face widens them); an 8px line across the page, coral for the live claim and periwinkle for what has unlocked, with a 2px gap, repainted per frame; a caps caption with the ticker, the half-life, the next halving and the age of the read. Below a dotted rule: three columns (logo and one sentence; terminal links; contract and source links with back to top), then a dotted-ruled row of three caps notes. No wordmark. Before the first read the figures show an ellipsis and the line is an empty track.

Section padding is 96px vertically and up to 144 to 160px at the bottom from `lg`; several sections start 40px below the previous one because the gradients join.

The terminal runs at max-width 1680px with 16px margins (20px from `sm`) under a sticky Deep Orbit header, 56px from `sm`. Screens are two-column grids with a 20px gap that open at `lg` or `xl` with fractional tracks such as `minmax(0,1.1fr) minmax(0,1fr)`; everything is one column below that. Panels pad 20px horizontally, table cells 12px vertically, and wide tables sit in a horizontal scroller with a fixed minimum width (520 to 760px) rather than collapsing. Below `sm` the four tabs take their own full-width row so none hides behind the wallet button.

Breakpoints are Tailwind's defaults (640, 768, 1024, 1280px). Spacing is the 4px Tailwind scale; the frontmatter `spacing` keys name the values that recur, they are not tokens in the code. Adjacent boxes (chips, tabs, step cards, FAQ rows, stat cells) are separated by a 1px gap rather than a border.

## Elevation & Depth

Flat. On the landing page depth comes from the gradients, from translucent boxes (white at 55%, Deep Orbit at 55 to 70%) with a backdrop blur of 8 or 12px over what is behind them, from a fine grain on the dark surfaces, and from the lit metal of the object. In the terminal it comes from porcelain ground against white panels with a 1px `line` border. Terminal panels and all landing surfaces carry no box shadow.

### Shadow Vocabulary
- **Lift** (`box-shadow: 0 2px 4px rgb(30 27 75 / 0.06), 0 18px 40px -18px rgb(30 27 75 / 0.28)`; token `--shadow-lift`): things that float above the page: the wallet menu, toasts, chart tooltips, the focused skip link.

### Named Rules
**The Hairline First Rule.** A terminal surface is separated by a 1px `line` border and nothing else. Only what floats above the page takes Lift. Surfaces on indigo carry no shadow at all.

## Shapes

Squared. The three radius tokens (`--radius-sm`, `--radius-md`, `--radius-lg`) are all 2px, applied to terminal buttons, fields, notices, menus, toasts, tooltips and chart cards. Landing boxes, chips, terminal panels, tabs and badges have no radius at all. 4px remains on the focus outline and skeleton bars. Full rounding survives only on small dots: the pulsing network dot, the toast icon and the tooltip series dot.

Markers are unrounded squares: the 5px coral marker, 3px inside a number box, 6px on badges, 7px legend and status swatches, 9px chart points, the 24px chart handle. Borders are 1px solid in the terminal. On the landing page lines are dotted (column guides, row rules, the interlude frame, chart gridlines) or dashed (the chart's now-marker and the interlude drawing). Glyphs are line drawings on a 64-unit grid, shown at 64 to 96px, in one solid 1px stroke.

## Components

### Buttons
Terminal buttons (`Button` in `ui.tsx`) are quiet and exact. Warm buttons are rationed to the next thing to do: the guided demo's current step and a screen's own primary action.
- **Shape:** 2px radius, weight 600, three heights: 32px (13px text, 12px side padding), 40px (14px, 16px), 48px (15px, 20px).
- **Spark:** spark gradient, Deep Orbit text, no shadow. Hover `brightness(1.05)`, active `brightness(0.95)`. The primary action of a view, once per view.
- **White:** white with Deep Orbit text, for the main action on a Deep Orbit surface while the spark is used elsewhere on the screen: the demo strip outside Market, Connect wallet.
- **Solid:** Royal Indigo with white text, hover Deep Orbit. The default, and the action in a table row (Exercise).
- **Glass:** white at 10% with white text, hover 20%. The secondary action on a Deep Orbit surface.
- **Outline:** white with a `line` border, hover border `peri` and fill `mist`.
- **Ghost:** Royal Indigo text, hover fill `royal` at 8%.
- **Disabled:** fill `line`, text `muted`, no shadow, `not-allowed` cursor. **Busy:** a spinning 16px arc precedes the label and the button is disabled.
- **Transition:** background, border, colour, shadow and filter over 150ms.

### Chips
- **Action chip (landing; `Action`, `Arrow`):** a label box and an arrow square with a 1px gap between them. Both are 32px high (`big`: 48px, 13px semibold label, 20px side padding); the label is `LABEL` with 12px side padding; both carry a 12px backdrop blur. `tone` names the surface underneath. Ghost: white at 10% with white text on dark (hover 20%), Deep Orbit at 7% with Deep Orbit text on light (hover 14%). Solid (the primary action): white label on dark (hover Ice), Deep Orbit label on light (hover Royal Indigo), with a coral arrow square that turns apricot on hover. Colours change over 200ms. On hover the 14px arrow leaves to the right while a second enters from the left (500ms, `ease-expo`). A secondary action may drop the arrow square. Inside dark panels the chip stretches to full width with the arrow square at its end.
- **Nav chip (landing header):** the ghost label box alone, in a row with 1px gaps, ending in "Open the app": a ghost label with a coral arrow square.
- **Section label (`SectionLabel`, `Marker`):** a 5px coral square with a `LABEL` line 16px beneath it, placed at the top left of a section, usually opposite a chip at the top right. In the mechanism and FAQ sections the marker stands alone above the heading; in the footer it is white.
- **Number box (`No`):** an 18px-high box, Deep Orbit at 8% (white at 10% on dark), holding a 3px square and a two-digit numeral in `num` at 10px. Numbers the mechanism steps and FAQ rows.
- **Badge (terminal):** 24px square-cornered box, 12px medium text, 1px border, 6px square plus label. Tones: ok (`#e9f7f5` / border `#bfe7e2` / `ok-ink`), warn (`#fef5d7` / `#f7d58a` / `warn-ink`), alert (`#ffe9ee` / `#fbb6c5` / `#be123c`), neutral (`mist` / `line` / `muted`), indigo (`#eef0ff` / `#cfd3f7` / `royal`).
- **Boxed tag (proof cards):** 20px high, 1px border of Deep Orbit at 20%, 10px caps.
- **Network box:** `label-caps` in a 32px box of white at 10% with an apricot dot pulsing (`pulse-dot` 2.4s ease-out infinite).

### Cards / Containers
- **Panel (terminal):** white, 1px `line` border, no radius, no shadow. Head: 20px side padding, 14px vertical, bottom hairline; the title is `label-caps` preceded by a 5px coral square, with an optional 13px hint in `muted`.
- **Stage (terminal, `Screen` in `terminal.tsx`):** the head of every screen, continuous with the header: `bg-panel` (Deep Orbit lit from below), the screen's name as a 28px semibold `h1`, one sentence in Ice, and on the right the screen's readouts (`Stat`: `label-caps` in Haze over an 18px `num` figure in white). Its foot, above a dotted rule of white at 25%, is the guided demo.
- **Guided demo strip:** the four steps by name (Fund, Write, Reclaim, Exercise), each with a 20px numbered square (done: a check; current: spark), the current one on a lighter cell. On Market every step has a line of description and the current step's button is spark; on the other screens it is one row with a white button. Hidden, it is restored from a header chip or, below `lg`, from the footer.
- **Instrument (terminal):** a `bg-night` section standing directly on the porcelain ground, never inside a white panel: 20px padding, the ticker at 20px `num` semibold, its actions (spark, then glass), large live readouts (`Stat big`, 24px), a 6px share bar (coral still alive, periwinkle unlocked, a 2px surface gap between them, repainted per frame) and the charts. A dotted rule of white at 25% separates its parts.
- **Dark panel (landing):** `bg-panel`, 16px padding (24px from `lg`), white text, internal dotted rules of white at 25%. Holds the mechanism chart and the vault table.
- **Step card and FAQ row (landing):** white at 55% with an 8px backdrop blur, stacked with 1px gaps. An open FAQ row is white at 80%.
- **Hero series card and tag:** Deep Orbit at 55 to 60%, 1px border of white at 15%, 12px backdrop blur; cells inside are white at 7% with 1px gaps.
- **Proof card:** a link whose top is a 16:10 `bg-panel-lit` block with 16px padding; tags, title and an arrow square (Deep Orbit at 7%, coral on hover) sit beneath it on the page ground.
- **Notice:** tinted with the badge tone pairs, 2px radius, 16px icon, 13px text with a semibold title; `role="alert"` for the alert tone, `status` otherwise.
- **Toast:** white, `line` border, 2px radius, Lift shadow, 20px square icon filled `ok`, `alert` or `peri`; enters with `toast-in` (8px rise, 0.98 scale, 4px blur) over 320ms `ease-expo`. The wallet menu uses the same keyframes at 220ms.
- **Skeleton:** 4px-radius shimmer bar (`#eceef8` to `#f6f7fc`, 1.4s linear), sized to the content it replaces.
- **Empty state:** left-aligned title (14px semibold) and a 13px explanation capped at 52ch; no illustration.

### Inputs / Fields
- **Style:** 44px, white, 1px `line` border, 2px radius; value right-aligned in `num` at 15px; unit label in its own cell behind a left hairline; label above at 13px medium with an optional "Use max" text link.
- **Focus:** border `peri` and a 2px ring of `peri` at 20%. Global focus elsewhere is a 2px `peri` outline offset 2px, which becomes apricot inside `.on-indigo`.
- **Error:** border `alert`, message beneath in `#be123c` at 12px, wired through `aria-describedby`.
- **Side switch (terminal trade ticket):** two tiles across the top of the ticket, each a 15px semibold title with a 5px square and a 12px line saying what the side does. The selected tile is `bg-night` with white text and a coral square; the other is white with a `mist` hover.
- **Half-life switch (landing):** two radio labels styled as chips with a 1px gap; the selected one is white with Deep Orbit text, the other white at 10%.

### Navigation
- **Landing header:** fixed 56px, no background, logo left (the dark-surface and light-surface logos cross-fade over 300ms as the tone flips), chips right.
- **Terminal header:** sticky Deep Orbit bar: logo, four `label-caps` tabs 32px high with 1px gaps (white at 10%, hover 20%; active is solid white with Deep Orbit text), from `xl` a chip naming any reference price that is stale (a 6px amber square, linking to the Audit screen's feeds), the network box from `lg`, and the wallet button (white with Deep Orbit text when disconnected, white at 10% when connected).
- **Terminal footer:** white with a top hairline, one `label-caps` line in `muted`, and the link that brings back a hidden guided demo.

### Tables
Terminal: head row in `label-caps` `muted`; rows divided by a top hairline; figures right-aligned in `num`; the selected row tints `#eef0ff` and its 5px leading square turns coral, hover tints `mist` over 150ms. A whole row is the hit target wherever a row selects something. Row headers carry the ticker in `num` semibold with a 12px descriptor beneath. Landing (inside a dark panel): head row in `LABEL` Haze, rows divided by dotted rules of white at 20%, status shown as a 7px square in the state colour with its label in Ice.

### FAQ
Native `<details>` sharing one `name`, so opening a row closes the others. The summary row is at least 52px: number box, 15px medium question, and a 26px Deep Orbit square holding a close icon turned 45° to read as a plus. Open, the square turns coral with a Deep Orbit icon and the icon turns back (500ms `ease-expo`). Where the browser supports `interpolate-size`, the row grows to its content over 0.5s `ease-expo`; elsewhere it opens at once.

### Live figures
`LiveNum` and `LiveText` (`src/lib/live.tsx`) repaint their own text nodes from one shared frame loop, without re-rendering React, projecting decay forward from the last chain read. Under `prefers-reduced-motion` the loop steps once a second instead of every frame; the figures stay live.

### Charts
Terminal (`charts.tsx`, on a chart card; the payoff chart draws one option in coral twice, solid if exercised now and dashed one half-life later, with the strike as a thin solid rule and the advisory reference price as the dashed bright one): grid lines `chart-grid`, horizontal only; axis ticks 11px Azeret Mono in Haze; series strokes 2px with a 12 to 14% area fill; the now-marker is a dashed `chart-strong` line with two 5px dots ringed in the surface colour; tooltips are white Lift cards. Chart animation is off. Legends are an 18px line sample plus a 12px Ice label.

Landing (mechanism panel): six dotted vertical lines of white at 25%, one per half-life; series strokes 1.5px in `CHART.live` and `CHART.unlocked` with a 10% fill under the live curve; a dashed marker of white at 80% carrying two 9px square points ringed in Deep Orbit and a 24px white square handle; ticks in `num` at 10px in Haze. A native range input laid over the plot handles pointer, touch and keyboard.

### The Sculpture
The landing page's one authored object (`src/components/sculpture.tsx`), rendered with three.js, which is loaded after first paint and only by that file. It is the Flint emblem made solid: two chrome orbit rings, leaning so they cross as the emblem's do, about a four-point spark cut as a coral jewel from two crossed spindles. Each ring is swept from a chamfered profile with a channel in its outer and inner wall, and every profile edge keeps its own normal, so chamfers catch the light as lines. A strip of coral lacquer (`#ff5876`) lies in the outer ring's channels along the share of the option that is still a live claim; a strip of periwinkle (`#6d76ff`) lies in the inner ring's along the share unlocked to its writer; the strips are rebuilt when the share moves by 0.2%. The metal reflects a small neutral studio built in code (a pale sky over dark ground split by a bright horizon, soft boxes, and two small panels in periwinkle and coral), so it reads as silver. The rings turn in their own planes, the whole tilts towards the pointer and eases to the `turn` it is given, and it arrives by growing its last 8%. With `wire` it is drawn as the dashed lines of its own hard edges. It renders only while on screen; under reduced motion it holds one pose and redraws once a second; without WebGL nothing is drawn and the page reads the same.

### Landing motion
- **First viewport (CSS):** `enter` (fade-up 12px, 0.5s `ease-expo`, delay `--i × 22ms + 30ms`) and `enter-rise` (headline lines rise 108% from a clipped baseline, 0.8s, delay `--i × 70ms + 20ms`). The source caps `--i` at 20, which starts at 470ms and lands at 970ms; the hero uses up to 12.
- **Scroll (GSAP, inside `useMotion`):** headings marked `data-split` split by line and rise 108% (1s, `expo.out`, 0.09s stagger); `[data-reveal]` blocks fade from 20px (0.8s, `expo.out`, 0.1s delay, 0.08s stagger); the column guides are drawn downwards as each section arrives (1.8s, `expo.out`, 0.12s stagger); the coral strike crosses each refused term on a 0.4 scrub and rows other than the active one drop to 40% opacity; the decay curves are drawn by scroll and never undrawn (`drawWithScroll`, catch-up 0.6s `power2.out`), after which the marker walks the first half-life once (2.6s, `power2.inOut`, cancelled on first touch). As the hero leaves, the object turns by a third of a revolution. At 768px and wider only, the hero copy and foot lift and fade and the object's stage drifts down on scrub. Lenis smooths scroll at lerp 0.11.
- **Ambient (CSS):** glyph dots travel along their paths (`march`, 14s linear, infinite); the interlude's orbits turn (`spin-slow`, 90s linear, infinite); the network dot pulses.
- **Hover:** chip arrows swap over 500ms `ease-expo`; colour changes take 200ms.

## Do's and Don'ts

### Do:
- **Do** keep Deep Orbit `#1e1b4b` as the darkest value on any surface, including shadows and text.
- **Do** keep corners square: use the 2px radius tokens or no radius, and draw markers, swatches and badges as squares.
- **Do** build landing actions from `Action`: a caps label box plus an arrow square, with `tone` set to the surface underneath and `solid` for the primary action.
- **Do** give every landing block that sits under the fixed header a `data-tone` marker, so the header ink flips with the surface.
- **Do** set small and tabular figures with `num`, right-aligned in tables, and use `LiveNum` for anything that changes continuously.
- **Do** take chart colours from `CHART` in `src/components/ui.tsx`.
- **Do** use `ok-ink` and `warn-ink` for state text on white, and pair every state colour with a text label.
- **Do** put Deep Orbit text on the spark gradient and on solid coral.
- **Do** add `.on-indigo` to any indigo surface so focus outlines turn apricot.
- **Do** keep first-viewport entrances in CSS and inside one second in total: with `enter`, `--i` must not exceed 20.
- **Do** set hidden start states for scroll reveals only inside `onArrive` (trigger `top bottom`, once), so a page that is never scrolled, printed or captured whole shows everything.
- **Do** build scroll motion inside `useMotion`, which runs only under `prefers-reduced-motion: no-preference`; with reduced motion no GSAP or Lenis exists and live figures step once a second.
- **Do** keep the terminal at its 13/14/15px scale and its tables scrolling horizontally at a fixed minimum width.
- **Do** label reference prices as advisory wherever they appear.
- **Do** keep "Capped downside. Exercise physically — even on weekends." verbatim, em dash included.

### Don't:
- **Don't** use black, charcoal or neutral grey shadows anywhere.
- **Don't** use pills or rounded cards; full rounding is for small dots only.
- **Don't** use raw `coral` or `peri` as a chart series colour, or a series colour as chart text.
- **Don't** use `ok`, `warn` or `alert` as small text on white, or as decoration.
- **Don't** fill a panel, a section or a block of text with coral or the spark gradient.
- **Don't** enlarge the terminal's type or loosen its row height to match the landing page.
- **Don't** hide content behind an entrance that needs a script, or let a reveal depend on scroll position at load.
- **Don't** animate chart series or re-render React for a ticking number.
- **Don't** use gradient text, or put a solid accent bar down one side of a box. One-sided dotted hairlines are rules and guides, not accents.
- **Don't** recolour, stretch or shadow the logo, or set Audiowide outside it.
- **Don't** add box shadows to landing surfaces, terminal panels or anything on indigo.
