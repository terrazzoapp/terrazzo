---
'@terrazzo/parser': patch
'@terrazzo/token-types': patch
---

Fix the position of tokens when using a resolver. Lint and parser errors showed unrelated code or wrong line numbers, because `token.source` had positions in the merged tokens along with the filename of the resolver. It now has the file and positions where the value of the token was set. The new `token.source.pointer` is the JSON pointer to the token within that file, and `sources` includes all files of the resolver.
