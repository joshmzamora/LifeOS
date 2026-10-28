# Component scope: user-visible LifeOS

Follow root `AGENTS.md` and `docs/CURRENT_PRODUCT_CONTRACT.md`. Current UI owners: `lifeos-app.tsx` and `lifeos-navigation-shell.tsx` (shell); `lifeos-workspace-views.tsx` (retained/lazy views); `week-view.tsx` (Calendar); `simple-todo-view.tsx` plus `todo-task-composer.tsx` (To Do); `utd-hub.tsx`, `utd-campus-panel.tsx`, `utd-dining-panel.tsx` (UTD); `mobile-pwa-launch-screen.tsx` (startup).

Mobile: content-first, simple lists, minimum 44px hit targets and 16px inputs; both themes and safe areas. To Do uses a **flat menu, not dropdowns**; add inline checklist entries under the individual class/list sections, never a global quick-add bar. Float + is **Calendar/Upcoming only**. Never resurrect push-notification UI. Do not create component stylesheets; put styles in `app/lifeos.css`. Existing `*-contract.test.*` tests often assert source shape; change tests when the requirement legitimately changes, not just to silence failure.
