# Upcoming UI research notes

The Upcoming redesign treats discovery differently from a normal personal calendar.

## Principles applied

- Default to a decision surface instead of a dense seven-day grid. The primary question is what is worth attending, not where every campus event sits spatially.
- Keep Week available for spatial reasoning and conflicts, and Agenda for high-density chronological scanning.
- Keep common controls visible (search and Free only), while moving long category filters behind one Filters control.
- Cap overlapping calendar stacks and expose hidden events through a +N overflow interaction instead of shrinking every event indefinitely.
- Keep event availability visible because discovery is only useful when LifeOS can distinguish events that fit from events that conflict with My Calendar.
- Preserve explicit AI priority metadata as the strongest ranking signal, but allow official Engineering, Career, Research, Innovation, and Honors classifications to seed For You even when an official event has not been AI-ranked yet.

## External patterns reviewed

- Google Calendar appearance settings expose Responsive, Comfortable, and Compact density modes, confirming that high-density calendars need explicit density management rather than one fixed spacing model.
- Notion Calendar allows users to change the number of visible days, reinforcing that one fixed seven-day view is not appropriate for every task or screen size.
- FullCalendar caps stacks with eventMaxStack/dayMaxEventRows and exposes hidden events with +more/popover interactions.
- Nielsen Norman Group progressive-disclosure guidance recommends keeping the most important options visible and deferring specialized controls until requested.

This file records design intent only. It does not change runtime behavior.
