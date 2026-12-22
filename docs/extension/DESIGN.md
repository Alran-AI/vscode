# Visual rules

Read from the approved boards (Light/Dark Work and Panels, plus StatesWork for the logic of working
states). Every value in the interface comes from a token on this page; components never write a
colour or a size of their own. The tokens take their values from the user's VS Code theme, so the
panel follows light, dark and high contrast.

## Shape of the panel

Four stacked parts, separated by 1px lines: **session tabs** (42px), **sections** (40px),
**page** (scrolls, 14px sides, 8–9px between blocks), **composer** (10px/12px around).

## Spacing

A 2px base: `2 4 6 8 10 12 14`. Gaps: 2 in icon rows, 6 between icon and label, 8 between buttons
and blocks, 10 between a marker and its text.

## Type

The user's UI font (`--vscode-font-family`) and editor font (`--vscode-editor-font-family`) in place
of the boards' Geist and Geist Mono. Sizes are multiples of the user's UI font size
(`--vscode-font-size`, 13px on the boards), so zoom and font settings carry through.

| Token | At 13px | Use |
| --- | --- | --- |
| `--a-text-xs` | 11 | section headings (uppercase, +.06em), times, counts |
| `--a-text-s` | 11.5 | secondary lines, error output |
| `--a-text-m` | 12.5 | buttons, tabs, card titles |
| `--a-text-base` | 13 | body, rows |
| `--a-text-l` | 13.5 | messages, composer |
| `--a-text-title` | 15 | page titles |
| `--a-text-hero` | 19 | the start screen question (−.02em) |

Weights: 400 text, 500 controls, 600 titles. Line height 1.5 for prose, 1.45 for monospace blocks.

## Colour

| Token | Light board | Dark board | Source in VS Code |
| --- | --- | --- | --- |
| `--a-bg` | #FFFFFF | #17171C | `sideBar-background` (side bar), `editor-background` (tab) |
| `--a-fg` | #0F1017 | #ECECF2 | `foreground` |
| `--a-muted` | #6B6C7E | #9A9BAB | `descriptionForeground` |
| `--a-line` | #E4E5EC | #2D2D36 | 12% `foreground` over the background |
| `--a-fill` | #F1F1F5 | #2A2A33 | 6% `foreground`: secondary button, user message, chips |
| `--a-hover` | #F6F6F9 | #1F1F26 | `list-hoverBackground` |
| `--a-code` | #F3F3F7 | #121216 | `textCodeBlock-background` |
| `--a-accent` | #6D3FD0 | #6D3FD0 | brand, fixed |
| `--a-accent-text` | #6D3FD0 | #B79CFF | brand, lighter on dark themes |
| `--a-ok` | #1A9E5C | #3DD68C | `testing-iconPassed` |
| `--a-warn` | #D98A00 | #F2B33D | `editorWarning-foreground` |
| `--a-err` | #D13B3B | #FF7B7B | `errorForeground` |

Tints are the colour mixed into the background: accent 12% for the active section and tab (26% for
its ring), warn 6% with a 40% border for the permission card, added/removed lines from
`diffEditor-insertedLineBackground` / `removedLineBackground`.

Purple appears only on the main action, live work and the active tab or section.

## Lines and corners

1px lines in `--a-line`. Corners: 6 chips, 7 small controls, 8 buttons and rows, 10 cards and user
message, 12 the permission card, 14 the composer. **No coloured bar at the left edge** of anything.

## Icons

18×18 outline icons, 1.5px stroke, round caps, drawn inline and coloured with `currentColor`.
15px in the header, 14px in rows and buttons, 11px for the close cross.

## Markers

Status is a square pixel marker plus a word. 7px in tabs and lists, 8px in tool rows and cards.
Green done, red failed, amber needs you, grey idle or stopped. **Working** is the 2×2 grid of
pixels (3px in tabs, 4px in rows): three purple at 100/60/30% and one hollow, stepping round while
the work runs, still with reduced motion.

## Controls

Buttons 28px high, 8px corners, 500 weight. Primary: accent fill, white. Secondary: `--a-fill`.
Danger: text in `--a-err` with a 30% ring. Link: accent text, no box. Icon buttons 28×28,
composer controls 24px high. Rows 27px (tool), 30px (session). Focus: 2px accent outline, 2px
offset; `contrastActiveBorder` in high contrast.

## High contrast

`contrastBorder` replaces every tint: cards, the active tab, the selected row and buttons get a
solid border, and markers keep their word next to them.

## Where the boards are not followed

- Fonts: the user's, not Geist (the brief: follow the user's theme and font sizes).
- Amounts, names, versions and sessions on the boards are sample data and never appear.
