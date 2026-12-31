# Design: Tide

The look of Ministry Tracker. It comes from the Crescendo project's "Tide" system, with this app's own people, words and rules. Tokens live in `src/app/globals.css`; the pieces live in `src/client/ui.tsx`.

## Principles

1. **One thing to do.** A leader opens the app in a rush. Each screen has one main button.
2. **Short, plain English.** "Who is here?", not "Mark attendance status". No sentence that can be dropped.
3. **People first.** Faces and names, not rows of data. The crowd in the pictures is the church.
4. **Say what happened.** Every screen has a loading, empty and error state, and a failure always says the work is safe.

## Colour

Light only for now.

| Use | Token | Value |
|---|---|---|
| Behind the panels | `page` | `#eef5f7` |
| Panels and cards | `card` | `#ffffff` |
| Quiet fills | `soft` | `#f2f6f8` |
| Borders: lines, controls, fields | `line`, `control`, `ring` | `#e1e8ec`, `#cfd9df`, `#7c8a96` |
| Text: main, quiet, on pale colour | `ink`, `mute`, `note` | `#0d1b2a`, `#52606d`, `#46535f` |
| Main action, ticks, where you are | `primary` | `#1f5bd8` |
| Money owed, absent, errors | `danger` | `#c4242a` |

`blue`, `teal`, `orange`, `violet`, `green`, `yellow` and `red` fill icon tiles and tint number cards. They sort things at a glance; a word always says the same thing. Small text never uses them.

## Type

Manrope, served by the app itself. Page title 26px/600, section title 16px/600, body 16px, second line 14px. Numbers on cards are 28 to 30px/700 with even-width digits. Sentence case everywhere. Fields are 16px so iPhones don't zoom in.

## Shape

Cards 20px round, buttons 12px, badges 8px, bottom bar fully round. One-pixel borders separate things; shadows are only for what floats (bottom bar, toast, sheet, swipe card). Targets are at least 44px; main buttons are 48 to 52px.

## Pieces

- **Page:** top bar, title, one line under it, content, and sometimes a fixed bottom button.
- **Moment:** sign-in, codes, "Report sent", "Saved on this phone". The crowd or a ring of faces above a white sheet, with one dark round button.
- **Number card:** pale colour, icon tile, big number, one short note.
- **Row:** tile, face or tick; name; second line; badge or arrow.
- **Tick / Hole:** here is a filled blue circle with a white tick; not here is an empty ring. Shape carries it, not only colour.
- **Avatar:** DiceBear "glass" with initials, always the same colours for the same name. No photos of members.
- **Crowd:** blue and teal people with white ticks, under the church logo on open space. Decoration only, hidden from screen readers.

## Movement

- Things answer in 100 to 160ms, appear in under 300ms, and leave faster than they came.
- Only position, size and opacity move.
- The swipe card follows the finger, keeps its speed when let go, and can be caught mid-air. Undo brings it back the way it left.
- The longer moments (faces gathering when a report lands) are kept for rare, happy events.
- Reduced-motion settings swap movement for simple fades.

## Checks

`npm run test:e2e` opens the screens on a phone and a laptop, and fails if one scrolls sideways or breaks a WCAG 2.2 AA rule that a machine can test.
