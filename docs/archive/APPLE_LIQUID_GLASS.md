# LifeOS Liquid Glass implementation notes

> **Historical, superseded.** Kept for background only. Current behavior is in [`docs/CURRENT_PRODUCT_CONTRACT.md`](../CURRENT_PRODUCT_CONTRACT.md); phone material rules are in [`docs/LIQUID_GLASS.md`](../LIQUID_GLASS.md).

This file records the design constraints for the installed mobile PWA so future changes stay aligned with Apple's Liquid Glass guidance instead of turning the whole interface into decorative blur.

- Liquid Glass is a functional layer for navigation and controls, not a general content-card material.
- The resting tab bar stays visually quiet, translucent, and in the LifeOS cream/green palette. Selection is communicated mainly with tint, weight, and icon treatment.
- Strong lensing/refraction is transient. It appears while a control is pressed or while the selected tab morphs from one destination to another, then settles away.
- Content scrolls beneath navigation so the glass has real visual context and depth.
- Primary controls can use restrained LifeOS-green tint; neutral glass otherwise remains mostly colorless and lets the content behind it influence the result.
- Motion and material are one system: short spring-like movement, a small amount of overshoot, and no persistent oversized bubble.
- Standard content surfaces remain normal materials without backdrop blur. Glass is reserved for navigation, presentation surfaces, and transient interactive controls.
- `prefers-reduced-motion` removes morphing and spring effects without changing information hierarchy.
