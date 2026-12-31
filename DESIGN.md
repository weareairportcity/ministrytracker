# Design

The supplied shadcn-style monochrome system, used in Operate mode. Tokens live in `src/app/globals.css`.

- **Surfaces:** canvas #f5f5f5, sidebar #fafafa, card #ffffff, hairline #e5e5e5.
- **Text:** ink #0a0a0a; muted #666666 (the supplied #737373 falls to 4.3:1 on canvas).
- **Red #e7000b:** errors, overdue, fees owed and destructive actions. Never decoration.
- **Type:** Geist 12–48px, 400/500/600. Tabular numerals for counts and money. Inputs 16px on phones.
- **Radius:** 18px controls, 24px cards. **Targets:** 44px minimum.
- **Marks:** present is solid ink with a tick; absent is outlined with a cross; unmarked is empty.
- **Motion:** 150–200ms ease-out for state. Springs only on the attendance deck. Reduced motion gets fades.
- **Cards** hold one task or one list. Never nested. Lists use hairline rows.
