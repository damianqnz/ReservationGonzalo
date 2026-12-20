# Design System — Arko palette

The project-wide visual language. Every new component, section or feature must
follow these tokens and rules; they are defined once in `src/app/globals.css`
(Tailwind 4 `@theme inline`) and consumed via Tailwind utility classes.

## Palette

| Token | Value | Use |
|---|---|---|
| `--color-background` / `bg-background` | `#131209` | page background (warm near-black) |
| `--color-text-main` / `text-text-main` | `#f3eadb` | primary text (crema) |
| `--color-text-muted` / `text-text-muted` | `color-mix(in oklab, #f3eadb 62%, #131209)` | secondary text (~`#958f82`) |
| `--color-primary` / `bg-primary` `text-primary` | `#d0703a` | accent (teja): buttons, highlights, links |
| `--color-surface` / `bg-surface` | `#1c1a11` | cards, modals, dropdowns |
| `--shadow-soft` | `0 8px 30px rgba(0,0,0,.5)` | card shadows |

Derived tones (rings, borders, dividers, underlines) use
`color-mix(in oklab, #f3eadb N%, transparent)` with N ≈ 28–35% — never raw
`rgba` greys. Glass surfaces (floating header, overlays) use the token colour
at reduced alpha + `backdrop-blur`, e.g. `bg-foreground/60 ring-1 ring-white/10
backdrop-blur-xl`.

## Typography

| Token | Font | Use |
|---|---|---|
| `--font-display` / `font-display` | **Hina Mincho** (weight 400 only) | headings |
| `--font-body` / `font-body` | **Zen Kaku Gothic New** (400/500) | body, UI labels |

Both load via `next/font/google` (`--font-hina`, `--font-zen`) in
`src/app/layout.tsx`. Hina Mincho has a single weight: never apply synthetic
bold or italics to display text (`font-synthesis: none` is set globally and
`h1–h6` default to weight 400). Emphasis in display type comes from size and
colour, not weight.

## Contrast rules (measured)

- Body copy: crema on background — **15.74:1** ✅
- Accent text on background — **5.42:1** ✅
- Button: `#131209` text on teja background — **5.42:1** ✅
- Muted text on background — **5.84:1** ✅
- Cream on teja — **2.90:1** ❌ never use for small text (buttons use `#131209` text on teja instead)
- Teja hover states use solid tints (`hover:bg-[#c96a34]` = 5.00:1, `active:bg-[#c46230]` = 4.59:1) — translucent alpha over dark surfaces drops below AA
- Surface vs background — 1.08:1 (faint): cards must carry `ring-1 ring-white/10` or an equivalent border

Focus visibility: `:focus-visible { outline: 2px solid #d0703a; offset 2px }`.

## Rules for new work

1. Use the tokens (`bg-background`, `text-text-main`, `text-text-muted`,
   `bg-surface`, `bg-primary`, `font-display`, `font-body`) — never hardcode
   `bg-white`, `text-gray-*`, `text-black`, or raw hex values in components.
2. Semantic status colours (error/success/warning) keep their hue but use
   dark-theme-legible variants: `text-*-400`/`300` for text, `bg-*-500/10` +
   `border-*-500/30` for tints.
3. Buttons: primary = teja background + `#131209` text; on dark surfaces use
   `text-background` for the label token.
4. Charts, inline `style={{ color: ... }}` and SVG fills reference
   `var(--color-*)`, not literals.
5. Interactive states must keep AA too: hover/active backgrounds are **solid**
   colours (never alpha over the page background), and `aria-current` nav links
   use full-opacity text (`text-white`), not `text-white/70`.
6. Verify with the repo's own tooling: `node scripts/axe-audit.mjs` (axe-core
   over the 5 public pages, desktop + mobile) and
   `node scripts/contrast-states.mjs` (normal/hover/focus/active sampling).
   Both must exit clean.
5. Status/pattern references for i18n keys, tokens or rules live in
   `AGENTS.md`/`CLAUDE.md` (kept local); this document is the public copy of
   the visual system only.
