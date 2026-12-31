---
"@terrazzo/cli": patch
---

Figma import skips values Figma still stores under a mode deleted from its collection. They no longer add a modifier context named `undefined`, or overwrite the live value in a single-mode collection.
