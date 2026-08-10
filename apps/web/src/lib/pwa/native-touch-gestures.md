# Native gesture boundaries

Standalone touch gestures intentionally reuse existing LifeOS actions instead of creating a parallel mutation path.

- Left-edge swipe navigates to the previously visited LifeOS tab.
- Task swipe right invokes the existing Complete/Reopen control.
- Task swipe left invokes the existing Edit control.
- Delete and scheduling changes are excluded because they require destructive confirmation or proposal review.
- Vertical scrolling wins before a horizontal gesture locks.
- The liquid-glass bottom navigation remains independent of these gestures.
