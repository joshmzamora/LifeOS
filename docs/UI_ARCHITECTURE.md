# LifeOS UI architecture

LifeOS has accumulated several platform and feature-specific styling layers while its native PWA UI evolved. This document defines the ownership rules so future UI work makes the system simpler instead of adding another override file.

## Global style entrypoints

`apps/web/src/app/globals.css`

- Base design tokens and legacy app layout primitives.
- Loaded first from the root layout.
- Do not use it for feature-specific cleanup.

`apps/web/src/app/lifeos-ui.css`

- Canonical ordered import list for every global UI compatibility/refinement layer.
- Loaded once from the root layout immediately after `globals.css`.
- Import order is intentional because later native refinement layers resolve earlier platform/feature rules.
- `native-ui-consistency.css` must remain last.

`apps/web/src/app/native-ui-consistency.css`

- Shared visual contract for typography, materials, radii, row/control sizing, sheets, focus, and tactile states.
- Prefer adding a reusable rule/token here only when it genuinely applies across multiple surfaces.

## Component styling

Prefer CSS Modules next to the component for styles that belong to one surface. Feature-specific global CSS should only exist when it must coordinate DOM owned by multiple components, bridge legacy class names, or depend on root-level PWA state attributes.

Before creating a new `*-polish.css`, `*-fixes.css`, or `*-final.css` file:

1. Check whether the component CSS Module can own the rule.
2. Check whether an existing feature layer in `lifeos-ui.css` owns the surface.
3. If the rule is shared across features, use the shared UI tokens/contract.
4. Add a new global layer only when none of those options fit.

## Native behavior ownership

- `layout.tsx` owns app-wide standalone detection, viewport protection, and the single add/edit sheet drag-dismiss implementation.
- `NativeAppChrome` owns app-wide native runtime behavior such as keyboard/viewport state, native back history, and legacy task-row swipe behavior.
- `UnifiedMobileNavigation` owns the visible mobile navigation destinations and More sheet.
- Feature bridges should remain narrowly scoped. When a bridge becomes stable and the underlying React surface is being edited anyway, move that behavior into the owning component instead of adding another bridge.

## Core navigation order

The core navigation contract is:

1. Today
2. To Do
3. Week
4. Inbox
5. Settings

Any code that maps `data-index` to a core destination must preserve that order. Secondary destinations such as Notes, Gym, and UTD are handled by the unified navigation layer rather than inserted into this core index.

## Cleanup rule

Deleting dead compatibility code is preferred over preserving it "just in case." When behavior has a newer canonical owner, remove the old implementation after confirming it is no longer mounted/imported. Keep architecture notes in `docs/`, not alongside runtime app files.
