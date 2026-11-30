# CAREQ design system (CF-05)

One token set, defined once in `app/globals.css` as HSL triplets and exposed through `tailwind.config.ts`. No hex or Tailwind palette colours (`blue-600`, `slate-950`) in components; `lib/design-tokens.ts` mirrors `--primary` only for places CSS cannot reach (manifest, DB defaults).

Direction: calm, operational, legible for ages 20 to 60. Deep teal on near-neutral paper, one sans family, borders over shadows, status always spelled out in words.

## Colour tokens

| Token | Value (HSL) | Use | Contrast |
|---|---|---|---|
| `background` | 180 9% 97% | page | |
| `card` / `popover` | 0 0% 100% | containers, dialogs | |
| `foreground` | 192 24% 11% | body text | 16:1 on card |
| `muted-foreground` | 192 9% 35% | secondary text | 6.4:1 on card |
| `primary` | 184 76% 24% | primary action, selection, focus ring | 6.7:1 with white |
| `primary-hover` | 184 76% 19% | primary hover | |
| `accent` / `accent-foreground` | 182 38% 92% / 184 76% 17% | selected nav, highlighted instruction | AA |
| `secondary`, `muted` | 190 14% 91% / 95% | neutral fills | |
| `border` | 190 12% 86% | region dividers (decorative) | |
| `input` | 192 9% 52% | control boundaries | 3.5:1 on card (1.4.11) |
| `destructive`, `success`, `warning`, `info` | + `-subtle` fills | alerts, badges | text on subtle ≥ 5:1 |

Queue status: `status-waiting` = info, `status-called` = primary (solid), `status-in-service` = success, `status-completed` = muted, `status-no-show` = warning. A badge always carries its label (`StatusBadge label=`); colour is never the only signal.

`.theme-display` (waiting-room TV) overrides the same names with a dark set: background 192 30% 8%, foreground 180 20% 96%, primary 184 76% 28% (6:1 with white), accent 182 50% 70% for focus and the live dot.

## Type

DM Sans (`--font-sans`) for everything; JetBrains Mono (`font-mono`) only for booking references that mix 0/O. All sizes in rem so OS and browser text scaling apply (`<meta name="text-scale" content="scale">`); never set a root font size. Ratio about 1.2.

| Class | Size / line | Use |
|---|---|---|
| `text-display-lg` | 3.5rem / 1.05, 700 | patient ticket number |
| `text-headline-lg` | 2rem / 1.2, 700 | landing title |
| `text-headline-md` | 1.5rem / 1.3, 600 | page titles (`PageHeader`) |
| `text-headline-sm` | 1.25rem / 1.35, 600 | dialog titles, status line |
| `text-title-md` | 1.125rem / 1.4, 600 | card and list titles |
| `text-body-lg` / `md` / `sm` | 1.125 / 1 / 0.875rem | copy |
| `text-label-md` / `sm` | 0.875 / 0.75rem | buttons, labels, badges (no tracking, no uppercase) |

Figures that compare (counts, ticket codes) use `tabular-nums`. TV type is fluid with a rem floor: `clamp(4rem, 2rem + 6vw, 14rem)` for the called ticket.

## Space, radius, elevation, borders

- Spacing: Tailwind 4px scale; named `xs..xxl` (0.25 to 3rem), `margin-mobile` 1rem, `margin-desktop` 2.5rem.
- Radius: `--radius` 0.5rem. `rounded-lg` containers, `rounded-md` controls, `rounded-sm` badges. No pills except dots and avatars.
- Elevation: none on cards. `shadow-overlay` only for dialogs and popovers.
- Borders: 1px `border` for regions, 1px `input` for controls. One container recipe: `.careq-card` / `CareqCard`.

## Layout widths and breakpoints

Tailwind defaults (`sm` 640, `md` 768, `lg` 1024, `xl` 1280). Containers: `max-w-patient` 32rem (patient single task), `max-w-sm` (sign-in), `max-w-careq` 80rem (staff and admin). Staff tables stack into rows below `md`.

## Controls and states

- Heights: staff 40px (`Button`/`Input` default, `sm` 36px), patient 48px (`CareqButton`, `FormInput`, `FormSelect`). Every target ≥ 44px tall or inside a 44px row.
- States: hover changes fill or border colour; press scales to 0.98; focus is a 2px `ring` outline offset 2px (global `:focus-visible` rule plus component classes); disabled is 60% opacity with no pointer events; invalid is `aria-invalid="true"` + `border-destructive` + linked message.
- Motion: `duration-micro` 120ms and `duration-short` 200ms, colour and transform only; nothing decorative; `prefers-reduced-motion` collapses all transitions and animations.

## Components (where they live)

| Need | Use |
|---|---|
| Button | `components/ui/button` (`buttonVariants` for links); `CareqButton` = large size for patient screens |
| Input, textarea, select | `ui/input`, `ui/textarea`, `ui/select` (staff); `FormInput`, `FormTextarea`, `FormSelect` (patient size) |
| Field with label, hint, error | `FormField` render prop: wires `id`, `aria-describedby`, `aria-invalid`; set `error` only after interaction or submit and move focus to the field |
| Checkbox, radio | `FormChoice` (native input, whole row is the target) |
| Search | a `<form role="search">` with `Input type="search"` and a submit button (Enter searches) |
| Dialog, confirm | `ConfirmDialog` (base-ui dialog: focus trap, Esc). Destructive actions are confirmed |
| Status | `StatusBadge` |
| Table | semantic `<table>` with `caption`, `th scope="col"`; see `StaffQueueBoard` |
| Tabs | `ui/tabs` |
| Empty, loading, error | `EmptyState`, `LoadingState` (`role=status`), `ErrorState` (`role=alert`); list skeletons in `careq/skeletons` |
| Notification | inline `Alert` (`info`, `success`, `warning`, `destructive`; only destructive is `role=alert`); transient `toast` from sonner |
| Page header | `PageHeader` (one h1, optional back link) |
| Navigation | `PublicHeader`, `StaffHeader` (role chip, `aria-current`), patient layout header |
| Container | `CareqPage` (public), layouts for `/patient`, `/dashboard`, `/admin` |

`components/admin/admin-ui.tsx` is a compatibility layer over the same tokens and `buttonVariants`; CF-08 moves its consumers to `components/ui` and deletes it.

## Role layouts

- Patient (`app/patient/layout.tsx`): skip link, wordmark only, one task per screen, 48px controls. Canonical routes: `/patient/book`, `/patient/verify`, `/patient/here`, `/patient/track`, `/patient/visits`. Public hub at `/` lists the four tasks; staff login is not in patient nav.
- Staff (`app/dashboard`): `StaffHeader` with role chip; desk roles see arrival beside the queue on `lg`; queue is a dense table with one primary action (Call next).
- Admin (`app/admin`): same header; configuration separate from clinical work; legacy panel labelled as legacy until CF-08.
- Display (`/queue`): `.theme-display`, landscape, newest call largest, ticket codes and destinations only (no names), no controls. CF-05 caps also-called tiles at five (six tickets total including the hero) with an “N more called” note when the board would overflow 1080p; CF-08 must replace that soft cap with a durable TV layout.

## Accessibility floor (WCAG 2.2 AA)

One `main` and one `h1` per screen; skip link first in tab order; visible focus on every control; status in text; live regions only for patient-relevant changes (not poll counters); no horizontal overflow at 320px or at 200% text; `html, body { overflow-x: clip }` is not a substitute for fixing overflow. Checked by `e2e/cf05-visual.spec.ts` (overflow by element edges, axe WCAG 2.x AA, focus walk, 200% text, skip link).

## Anti-slop rules

No gradients, glass, decorative shadows, eyebrows, tracked uppercase labels, icon coins, hero blocks, marketing copy, em dashes in copy, `transition-all`, or colour literals. `node .agents/skills/hallmark/scripts/sloplint.mjs app components --scope app --genre modern-minimal` must report 0 FAIL.
