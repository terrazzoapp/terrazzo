---
"@terrazzo/cli": patch
---

Fix `tz build --watch` starting a new build while the previous one is still running. Rebuilds now run one at a time, and updates that arrive mid-build collapse into a single follow-up build.
