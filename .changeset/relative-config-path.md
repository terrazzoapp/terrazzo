---
"@terrazzo/cli": patch
---

Resolve a relative `--config` path from the working directory again. Since 2.11 it was imported relative to the CLI's own files, which ignored the config in packages without `"type": "module"` and printed a misleading Node 22 warning everywhere. `tz build --watch` now also reloads when the config file changes.
