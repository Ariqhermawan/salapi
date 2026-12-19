# inter-money-signs.woff2

Three glyphs for money lines: U+20B1 ₱ (peso), U+20AB ₫ (dong) and U+2248 ≈. Outfit has none of them. `money-signs.css`
declares this file in the "Outfit Variable" family for those three code points only.

- Source: Inter 4.001 (`Version 4.001;git-66647c0bb`), `ofl/inter/Inter[opsz,wght].ttf` in
  [google/fonts at dbfdcd6c](https://github.com/google/fonts/tree/dbfdcd6cf817c18d0ea706577a40d9c490f2d821/ofl/inter),
  sha256 `29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031`. Upstream: https://github.com/rsms/inter.
- Why Inter: Noto Sans 2.015 (google/fonts `ofl/notosans`) has ₱ and ₫ but no ≈.
- Cut with [subset-font](https://www.npmjs.com/package/subset-font) 2.10.0 (HarfBuzz), text `₫₱≈`, woff2, both axes
  kept (wght 100 to 900, opsz 14 to 32): 3,028 bytes.
- License: SIL Open Font License 1.1, [OFL.txt](OFL.txt), copied unchanged from the same commit.
