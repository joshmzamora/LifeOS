# iPhone Liquid Glass material

Owner: `apps/web/src/app/styles/glass.css` (the sixth and last layer imported by `apps/web/src/app/lifeos.css`). Added 2026-11-15.

LifeOS is used mostly as an installed iPhone PWA. This layer makes it read as an iOS 26 app: content floats on translucent glass over a softly tinted backdrop, and navigation chrome is a blurred capsule above the content.

## What the layer owns

| Area | Owned here | Still owned elsewhere |
| --- | --- | --- |
| Tokens | `--glass-*` (fill, stroke, hairline, specular, shadow, blur, radius, ambient strength, font) and the phone values of `--lifeos-nav-*` and `--lifeos-page-title-*` | Destination accents (`foundation.css`) |
| Backdrop | `.app-shell::before` fixed gradient tinted by `--lifeos-content-accent` | Per-view accent selection (`foundation.css`) |
| Dock | Material, radius, active-tab tint | Layout, safe areas, keyboard hiding (`mobile.css`, `components.css`), behavior (`navigation.tsx`) |
| To Do, Dining, Upcoming, More, Gym | Card/capsule material, type scale, row shape | Layout grids, hit targets, states and all behavior (`product.css`, `components.css`, the components) |

## Rules

1. **Phone only.** Every rule sits inside the phone media query `(max-width: 720px), (max-width: 1024px) and (max-height: 500px) and (orientation: landscape)`. Desktop and tablet presentation belong to `desktop.css`. A contract test enforces this.
2. **Blur is for floating chrome.** `backdrop-filter: var(--glass-blur)` is allowed on the dock, Gym's tab bar and workout action bar, the To Do toast, the Calendar create button and the sticky Settings section nav (it floats over scrolling routines). In the installed app a fixed status-bar scroll edge (`.app-shell::after`) fades content under the translucent iOS status bar; it is a gradient, not a blur. Scrolling cards use `--glass-fill` + `--glass-stroke` + `--glass-specular` only: over the soft backdrop they look the same and keep long lists smooth. The contract test lists the allowed selectors; extend it deliberately.
3. **Write unprefixed `backdrop-filter` only.** The CSS toolchain adds `-webkit-backdrop-filter`. A hand-written prefixed/unprefixed pair using `var()` is collapsed to the prefixed declaration alone, which silently disables blur in non-WebKit browsers.
4. **Declarations are `!important`.** Older layers contain many high-specificity `!important` rules. This layer is the final word on phone material, so its declarations are uniformly `!important` rather than escalating selectors one by one. Where an older rule was fully replaced (the phone masthead, flat To Do picker colors) it was deleted from `mobile.css` instead of being overridden.
5. **Reduced transparency.** The final block maps the tokens to opaque surfaces and turns blur and the backdrop tint off. New glass surfaces must be built from the tokens so they inherit this.
6. **No motion here.** The backdrop is static. Press and selection feedback stay with the existing owners.
7. **Keep 44px targets.** Where a capsule is visually shorter than 44px, extend the hit area with a pseudo-element instead of shrinking the target.

## Building a new glass surface

```css
/* inside the phone media query in glass.css */
html body .app-shell .workspace .my-card {
  border: 1px solid var(--glass-stroke) !important;
  border-radius: var(--glass-radius) !important;
  background: var(--glass-fill) !important;
  box-shadow: var(--glass-specular), var(--glass-shadow) !important;
}
```

Use `--glass-radius-small` for banners and inline panels, `999px` for capsules, `--glass-fill-strong` for a selected or raised element, and `--glass-hairline` for inset row separators. Tint selection with `color-mix(in srgb, <destination accent> 24%, var(--glass-fill-strong))`.

## Gym accent

Gym styles use `--green` as their accent, which is a neutral gray in the base theme. Inside `.gym-app-polish_gymApp`, `.gym-surface_shell` and `.rcw-panel` this layer sets `--green` to the training green and defines `--gym-on-accent` for text on solid accent fills. When adding a solid-accent Gym button, add it to the on-accent selector list in the Gym section.

## Verifying a change

There is no physical-device automation in this repository. Use Chrome device emulation at 320, 390 and 430px wide in both themes, with `display-mode: standalone` emulated, and check: backdrop visible behind cards, dock blur, no horizontal overflow, 44px targets, and the reduced-transparency fallback. Confirm on an installed iPhone before calling a visual change verified on device.

## Known follow-ups

- The dock highlights **Dining** while Gym or Campus hours is open, because the dock only knows the top-level `utd` view. Highlighting **More** for those sections needs the UTD section passed to `Navigation`.
- Sheets and dialogs (task details, add event, Gym pickers) still use opaque surfaces.
- My Calendar's Schedule / Timeline / Month switch and the Settings page body have not been restyled beyond shared tokens.
