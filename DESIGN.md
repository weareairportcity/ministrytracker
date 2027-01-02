# Design

The look of Docket, approved on 1 January 2027. Tokens live in `src/app/globals.css`; the pieces live in `src/client/ui.tsx` and the pictures in `src/client/art.tsx`.

## Principles

1. **One thing to do.** A leader opens the app in a rush. Each screen has one main button.
2. **Short, plain English.** "Who is present?", not "Mark attendance status". No sentence that can be dropped.
3. **Time, not money.** Reminders say what is due and by when. They never use the fee to push.
4. **Say what happened.** Every screen has a loading, empty and error state, and a failure always says the work is safe.

## Colour

Light only for now. No gradients anywhere.

| Use | Value |
|---|---|
| Main action, ticks, where you are | `#ff5406` |
| Small orange words and links | `#c23f00` |
| Pale orange behind things | `#fff0e8` |
| Pages of the logo when it flips | `#ff7a3d`, `#ff9b69`, `#ffbc98`, `#ffdcc9` |
| Due or late: fill, words, pale | `#dba400`, `#765400`, `#fff6d9` |
| Mistakes, absent, fees | `#a61b4b` |
| Sorting: teal, violet, green | `#2ec4b6`, `#8b7cf6`, `#6cc76a` |

Colours sort things at a glance; a word or a sign always says the same thing. Small text never uses the bright ones.

## Type

Manrope, served by the app itself. Body is 16px and fields are never smaller, so iPhones don't zoom in. Numbers use even-width digits. Sentence case everywhere.

## Logo

Stub: a ticket with a tick. It is on every page. The church's name is written out; its logo is not used. On opening, the pages flip and settle on the mark.

## Pieces

- **Page:** top bar, title, one line under it, content, and sometimes a fixed bottom button.
- **Moment:** sign-in, codes, "Report sent", "Saved on this phone". Report sheets or a ring of faces above a white panel.
- **Report sheets:** A4 pages dealt one by one, with no outline and one faint shadow.
- **Number card:** pale colour, icon tile, big number, one short note.
- **Label:** a pale pill with a solid round icon and darker bold words.
- **Banner:** dark, at the top, for news that comes while the app is open.
- **Notices:** what still waits for you has a button; the rest is a plain list.
- **Tick or ring:** here is a filled circle with a tick; not here is an empty ring.
- **Avatar:** DiceBear "glass" with initials, always the same colours for the same name. No photos of members.

One-pixel borders separate things; shadows are only for what floats. Every target is at least 44px.

## Movement

- Things answer in 100 to 160ms, appear in under 300ms, and leave faster than they came. Rare moments may take longer.
- Only position, size and opacity move.
- The swipe card follows the finger, keeps its speed when let go, and can be caught mid-air.
- Reduced-motion settings swap movement for simple fades.

## Checks

`npm run test:e2e` opens the screens on a phone and a laptop, and fails if one scrolls sideways or breaks a WCAG 2.2 AA rule that a machine can test.
