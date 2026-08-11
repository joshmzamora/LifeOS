# Native tablet shell boundaries

- 721-1024 px standalone widths use the existing liquid-glass bottom navigation as a centered floating tablet tab pill.
- 1025-1366 px standalone touch-capable widths keep the existing sidebar and restyle it as an iPad-style material pane.
- Tablet form sheets remain centered and rounded instead of expanding into the phone full-height sheet.
- Split-view resizing updates tablet state live through the visual viewport.
- Hardware keyboard shortcuts: Command/Control 1-4 switch LifeOS views, Command/Control N opens a new item, Command/Control comma opens Settings.
- Shortcuts are disabled while editing text and do not replace existing accessible controls.
- No scheduler, task, navigation, or liquid-glass mutation path is duplicated.
