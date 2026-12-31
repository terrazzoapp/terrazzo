---
"@terrazzo/parser": patch
"@terrazzo/plugin-tailwind": patch
---

Fix plugin-tailwind template path resolution to consistently resolve relative to the project root (cwd), matching how other config paths are resolved. If `outDir` is not the project root and your `template` path was written relative to `outDir`, update it to be relative to the project root.
