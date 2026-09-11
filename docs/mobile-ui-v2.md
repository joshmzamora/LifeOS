# LifeOS Mobile UI v2

The phone experience is a product surface, not a compressed desktop layout.

## Product contract

- Keep five primary destinations visible in the bottom navigation: Calendar, To Do, Roommates, UTD, and More.
- Keep bottom navigation and content clear of device safe areas.
- Use at least 44px interaction height for primary mobile controls whenever practical.
- Keep one obvious primary action per screen. LifeOS uses Quick Add as the global capture action outside Settings.
- Keep Calendar as a selected-day touch surface on phones rather than a seven-column miniature desktop calendar.
- Keep dense secondary options behind progressive disclosure instead of wrapping toolbars into multiple rows.
- Use bottom sheets for contextual editing and event details, not for primary navigation.
- Preserve desktop behavior and desktop information density.
- Respect reduced-motion preferences.

## Active mobile CSS

`apps/web/src/app/mobile-lifeos-v2.css` owns the phone shell and shared mobile surfaces. The former `mobile-calendar-day.css` and `mobile-calendar-polish.css` patch layers were retired when this system was introduced.

Component CSS can still provide component-specific responsive behavior, but new global mobile behavior should be added to the v2 system instead of creating another page-level `mobile-*.css` patch file.

## Research basis

- Apple Human Interface Guidelines: Accessibility and Buttons. iOS controls are designed around a 44x44 pt default target and adequate spacing.
- Apple Human Interface Guidelines: Toolbars. Keep toolbar items deliberate and avoid overcrowding.
- Nielsen Norman Group: Progressive Disclosure. Defer secondary controls, especially on mobile.
- Nielsen Norman Group: Bottom Sheets. Use sheets for contextual information and controls while preserving underlying context, not for always-needed navigation.
