---
name: Permit Docs
description: Developer documentation for Permit, on the www.permit.io "precision industrial" design system.
colors:
  accent: "#944eef"
  button: "#7b35dc"
  on-primary: "#fdfcff"
  night: "#26212e"
  graphite: "#161522"
  link: "#6a2bc4"
  bg: "#fbfaf8"
  surface-1: "#f3f1ed"
  surface-2: "#e9e6e0"
  text: "#161522"
  text-2: "#4a4857"
  text-muted: "#5f5d6b"
  border: "#dcd8d1"
  success: "#146b49"
  warning: "#a24d00"
  danger: "#a8233b"
  link-dark: "#b78af5"
  bg-dark: "#161522"
  surface-1-dark: "#1e1b29"
  surface-2-dark: "#2a2635"
  text-dark: "#f3f1ed"
  text-2-dark: "#c3c1c9"
  text-muted-dark: "#a19fab"
  success-dark: "#56c99b"
  warning-dark: "#ff953f"
  danger-dark: "#f07a8a"
typography:
  display:
    {
      fontFamily: "Albert Sans",
      fontSize: "clamp(2.25rem, 1.35rem + 2.75vw, 3.75rem)",
      fontWeight: 600,
      lineHeight: 1.04,
      letterSpacing: "-0.025em",
    }
  h1:
    {
      fontFamily: "Albert Sans",
      fontSize: "2.5rem",
      fontWeight: 600,
      lineHeight: 1.08,
      letterSpacing: "-0.025em",
    }
  h2:
    {
      fontFamily: "Albert Sans",
      fontSize: "1.75rem",
      fontWeight: 600,
      lineHeight: 1.2,
      letterSpacing: "-0.02em",
    }
  h3:
    {
      fontFamily: "Albert Sans",
      fontSize: "1.3125rem",
      fontWeight: 600,
      lineHeight: 1.2,
      letterSpacing: "-0.015em",
    }
  intro: { fontFamily: "IBM Plex Sans", fontSize: "1.125rem", fontWeight: 400, lineHeight: 1.65 }
  body: { fontFamily: "IBM Plex Sans", fontSize: "1rem", fontWeight: 400, lineHeight: 1.65 }
  ui: { fontFamily: "IBM Plex Sans", fontSize: "0.875rem", fontWeight: 450, lineHeight: 1.4 }
  label:
    {
      fontFamily: "IBM Plex Mono",
      fontSize: "0.8125rem",
      fontWeight: 500,
      lineHeight: 1.4,
      letterSpacing: "0.01em",
    }
  code: { fontFamily: "IBM Plex Mono", fontSize: "0.8125rem", fontWeight: 400, lineHeight: 1.65 }
rounded:
  chip: "4px"
  control: "6px"
  card: "10px"
  panel: "14px"
---

# Design System: Permit Docs

## Overview

The docs are the reading room of www.permit.io: the same materials (paper, ceramic, graphite, one violet), the same three typefaces and the same rendered objects, applied with more restraint. Neutrals do the work. Hierarchy comes from type weight, space and hairlines.

The source of truth is code: `src/css/tokens.scss` (every colour, with its contrast ratios), `src/css/base/_typography.scss` (type scale), `src/css/components/*` (one partial per surface), `src/css/prism/night.ts` (syntax colours) and `src/data/art.ts` (rendered objects). The frontmatter above mirrors them; when they disagree, the code wins and this file is stale.

**The Mirror Rule.** Brand tokens mirror www.permit.io. Change a brand value in both places together.

The name is Permit, not Permit.io, in the logo, titles and interface. Web and email addresses keep `.io`.

## Colors

Every colour is a role in `tokens.scss`. Components read `--pm-*` tokens, or the Infima variables mapped onto them, never raw hex.

- **Violet** is the system and its actions. `--pm-purple` draws lines, active rules and focus rings and is never text. `--pm-link` is every violet word. The violet key (`--pm-key-primary`) is the primary button, the same on every surface.
- **Neutrals**: paper page, ceramic insets (inline code, notes, table heads), hairline borders. Three inks: `--pm-text`, `--pm-text-2` for secondary copy, `--pm-text-muted` for labels and marks.
- **Status**: green means allowed, red means denied or dangerous, amber means a warning. An allow or deny verdict always pairs an icon with the word. None of them decorates.

**The Night Rule.** Some surfaces are dark in both colour modes: navbar, landing hero, code, footer. `tokens.scss` remaps the token names on them, so a component is right wherever it stands. To make a new surface dark, add its class to that list (or use `pm-tone-night`); never write a dark variant by hand.

**The Measured Contrast Rule.** `node scripts/token-contrast.mts` prints the ratio table and fails below 4.5:1. `scripts/audit-a11y.mts` must stay at zero findings.

## Typography

- **Albert Sans 600**: headings and card titles. The larger, the tighter.
- **IBM Plex Sans**: body and UI. Prose is capped at `--pm-measure` (37rem); code, tables and figures use the full column.
- **IBM Plex Mono**: code, and the small sentence-case labels that name a kind of thing (sidebar section, TOC heading, diagram label, default admonition type). Never sentences, never uppercase.

No text below 13px. Links in running text are always underlined.

## Layout

- **Docs frame**: 60px navbar, 300px sidebar, an article column of 42rem, a 16rem sticky TOC. Below 996px the sidebar becomes a drawer and the TOC is hidden.
- **Landing pages** (`full_width_container`): a night hero, then sections on a 77.5rem column. The page rises out of the hero on one curved edge; it is the only curve on the page.
- Space above a heading is always larger than space below it.
- Vary the section shape on a landing page: cards, ledger rows, diagram, tiles, task links.

## Elevation and shape

Flat. Depth is a surface step or a 1px hairline; the navbar dropdown, and buttons, are the exceptions. Radii: chip and inline code 4px, controls 6px, buttons 8px, cards, code, tables and callouts 10px, the hero's code panel 14px. No glows, no gradients and no hover lifts outside a button. A box that scrolls sideways shows a soft shade at the edge it continues past (`mixins.scroll-shade`).

## Components

- **Buttons**: keys, as on www.permit.io: glass in a satin bezel. `mixins.button-primary` is violet glass, `mixins.button-clear` its clear sibling. One primary per section. Small tools (copy, enlarge, close) stay flat.
- **Cards**: paper on paper with a hairline that darkens on hover. A card has its own rendered object, a real step number, or nothing. No icon tiles.
- **Code**: graphite in both colour modes, mono file name, language tabs with a 2px violet rule. Highlighted lines get a violet tint and a 2px inset rule.
- **Admonitions**: note and tip are ceramic asides; info has a violet tint; only warning and danger take a status colour, so a coloured box means "stop and read".
- **Tables**: a hairline frame, ceramic head, row hairlines. No zebra, no vertical rules. Tables with 15+ rows keep a sticky header. On a phone, code in cells wraps, and tables of four or more columns hold their first column while the rest scrolls.
- **Diagrams**: `StageFlow` for a request in stages, `DiagramFrame` around it. Mermaid is painted from tokens in `_mermaid.scss`; a diagram's own `style` lines still win, so use palette values there. `src/theme/Mermaid` keeps labels at 12px or more: a wide diagram scrolls in its own box and opens at full size with Enlarge.

## Rendered objects

`static/images/art` holds renders from the www.permit.io collection (`src/data/art.ts`, shown with `PageArt`).

1. An object names its subject: the glass arch is the MCP Gateway, the low graphite box is the PDP, a robot is an AI agent. It never fills space.
2. Beside a title it marks the first page of a section (`PAGE_ART`), and only that. Guides and reference pages have none.
3. A home card shows the object that stands on the page it opens.
4. Never drawn by hand and never cropped from another picture. No render, no object.
5. Check, the Akita, appears on the docs home, the walkthroughs landing and the 404 page. He watches.
6. Beside or above text, never behind it. `alt=""`, because the title next to it says the word.

## Motion

180ms colour and border transitions, plus two scenes: the PDP's lamp on the home page comes on, and a request travels through a `StageFlow`. A scene plays once, explains something, and stands finished without script or with `prefers-reduced-motion`.

## Don't

- Don't select hashed CSS-module classes (`[class*=...]`).
- Don't use violet, green or amber for decoration.
- Don't draw a coloured side stripe on a card, callout or admonition.
- Don't use shields, padlocks or rockets as new icons.
- Don't ship a visual change without checking both themes at 1440px and 390px.
