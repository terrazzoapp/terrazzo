---
'@terrazzo/parser': patch
'@terrazzo/token-types': patch
---

Fix `token.source` when using a resolver. It pointed to the resolver file, at the position of the token in the merged tokens. It now points to the file and node that set the token's value, so lint errors show the right code. The new `token.source.pointer` is the JSON pointer to the token within that file. `sources` includes all files of the resolver.
