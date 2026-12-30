---
"@terrazzo/cli": patch
---

Figma import reports Figma’s response when a variables request is refused (a missing `file_variables:read` scope, an invalid token, no access to the file) instead of the source of `Response.text`.
