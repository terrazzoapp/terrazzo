---
"@terrazzo/plugin-swift": patch
---

Convert colors to Display P3 before writing them to the asset catalog. Colors were labelled `display-p3` but kept the coordinates of their own color space, so sRGB tokens appeared more saturated on P3 displays. Components are now rounded to 6 decimal places, like plugin-android.
