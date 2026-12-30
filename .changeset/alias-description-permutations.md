---
"@terrazzo/plugin-css": patch
---

Keep each alias token’s own `$description` when aliases are redeclared under `permutations` and `modeSelectors`, falling back to the target token’s description only when the alias has none.
