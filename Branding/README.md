# Offerlane brand

## The mark: Orbit
A ring that opens toward the upper right, with a green dot just past the gap: your path, and the offer waiting at the end of it. It is one round-capped arc and one circle, so it stays clean from a 16 px favicon to a 1024 px app icon.

| File | Use |
| --- | --- |
| `offerlane-icon.svg`, `offerlane-icon-512.png`, `offerlane-icon-1024.png` | macOS app icon with margin and soft shadow. Stores, Dock, installers |
| `offerlane-ios.svg`, `offerlane-ios-1024.png` | iOS app icon: full-bleed square, no rounding or shadow (iOS rounds it) |
| `offerlane-tile-flat.svg` | The same tile with no margin or shadow. Favicons, extension, Windows, Android launcher |
| `offerlane-mark-dark.svg` / `offerlane-mark-light.svg` | The mark alone, for dark or light backgrounds |
| `offerlane-wordmark-light.svg` / `offerlane-wordmark-dark.svg` | Mark plus the name, for light or dark pages. README, website header |
| `offerlane-social.svg` / `.png` (1280 x 640) | Social and link-preview card |

Text in every SVG is converted to outlines, so nothing depends on an installed font.

## Colour
| Name | Hex | Use |
| --- | --- | --- |
| Night | `#07070F` to `#17162E` | Icon tile, dark surfaces |
| Orbit indigo | `#6366F1` to `#A5B4FC` to `#E0E7FF` (dark UI), `#3730A3` to `#4F46E5` to `#818CF8` (light UI) | The ring |
| Offer green | `#10B981` to `#6EE7B7` on dark, `#059669` to `#10B981` on light | The dot and success states |

The ring gradient runs bottom-left to top-right, the dot gradient the same way. The in-app palette (`App/Sources/DesignSystem/Tokens.swift`) is unchanged and still passes the contrast check.

## Geometry (1024 canvas)
- Ring: centre (512, 512), radius 200, stroke 112, round caps. Path `M 709 477 A 200 200 0 1 1 547 315`.
- Dot: centre (660, 364), radius 46, sitting in the opening, 14 units clear of both caps.
- In the app tile (824 px, corner radius 186) the mark is drawn at 100 %. For the iOS icon and the Android adaptive foreground it is enlarged to keep the Android safe zone (about 66 of 108 dp).

## Type
Wordmark: Inter Display Medium, lowercase "offerlane", tracking -2 %. In running text the name is written "Offerlane".

## Using it
- Keep clear space around the mark equal to the dot's diameter.
- Smallest sizes: mark alone 16 px, wordmark 96 px wide.
- Do not rotate, recolour, close the gap, add outlines or shadows, stretch the mark, or place it on a busy photo.
- On light backgrounds use the light files; on dark backgrounds use the dark files.

## Regenerating
`Branding/source/build_logo.py` rebuilds the SVGs (`OUT=out INTER_DIR=/path/to/inter python3 build_logo.py`). `Branding/source/rasterize.py` renders every platform PNG and the Windows `.ico` from those SVGs into repo-relative paths (`PACK=pack python3 rasterize.py`), including the Android launcher set and the vector adaptive icon.
