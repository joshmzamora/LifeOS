# Upcoming UI research follow-up

> **Historical research / audit, not current implementation instructions.** Use [Current product contract](../CURRENT_PRODUCT_CONTRACT.md) and [UI architecture](../UI_ARCHITECTURE.md) for today's behavior. Read this file for design rationale, not to reintroduce removed UI.


The Upcoming experience is intentionally decision-first rather than a seven-day grid with every campus event competing for equal attention.

## Product hierarchy

1. **For You** answers: what deserves attention?
2. **Week** answers: where does it fit in time?
3. **Agenda** answers: what is happening, in order, when volume is high?

The default surface should minimize visible controls. Search and schedule fit are high-frequency actions; category detail belongs behind progressive disclosure. My Calendar remains the commitment layer, while Upcoming remains discovery-only.

## Dense-calendar rules

- Only genuinely overlapping events share horizontal space.
- A collision stack is capped instead of shrinking indefinitely.
- Hidden collisions are represented by `+N` overflow.
- Must Attend and High Value events receive visibility preference before lower-priority events when the stack is capped.
- Search can be focused with `/` without adding another persistent control.

## Research references

- Google Calendar offers compact, comfortable, and responsive density settings: https://support.google.com/calendar/answer/6084644
- Notion Calendar supports changing the number of visible days and zooming calendar hours: https://www.notion.com/help/notion-calendar-settings
- FullCalendar caps simultaneous event stacks and exposes overflow through a `+more` interaction: https://fullcalendar.io/docs/eventMaxStack
- Nielsen Norman Group recommends progressive disclosure for keeping common tasks simple while making secondary controls available on demand: https://www.nngroup.com/articles/progressive-disclosure/
- WCAG 2.2 defines a 24x24 CSS-pixel minimum target-size criterion, with larger targets preferable for touch-heavy surfaces: https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html

## Safety boundary

Upcoming discovery never removes or changes My Calendar commitments. Schedule-fit evaluation reads existing commitments, including recurring classes and work sessions. Existing personal commitments such as Camp Invention remain untouched unless the user explicitly changes them.
