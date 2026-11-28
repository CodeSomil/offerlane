# Offerlane brand

## The mark
Two lanes sweep up and meet at one dot: the path you take, and the offer at the end of it. It is drawn with two round-capped strokes and a circle, so it stays sharp from a 16 px favicon to a 1024 px app icon.

| File | Use |
| --- | --- |
| `offerlane-icon.svg`, `offerlane-icon-512.png`, `offerlane-icon-1024.png` | App icon with the macOS margin and soft shadow. Stores, Dock, installers |
| `offerlane-tile-flat.svg` | The same tile with no margin or shadow. Favicons, browser extension, Windows, Android launcher |
| `offerlane-mark-dark.svg` / `offerlane-mark-light.svg` | The mark alone, for dark or light backgrounds |
| `offerlane-wordmark-light.svg` / `offerlane-wordmark-dark.svg` | Mark plus the name, for light or dark pages. README, website header |
| `offerlane-social.svg` / `.png` (1280 x 640) | Social and link-preview card |

Text in every SVG is converted to outlines, so nothing depends on an installed font.

## Colour
| Name | Hex | Use |
| --- | --- | --- |
| Night | `#07070F` to `#17162E` | Icon tile, dark surfaces |
| Lane indigo | `#4F46E5` (light UI), `#818CF8` (dark UI) | Primary lane, buttons, links |
| Lane mist | `#C7D2FE` | Light end of the main lane |
| Offer green | `#34D399` on dark, `#10B981` on light | The dot and success states |

The in-app palette (`App/Sources/DesignSystem/Tokens.swift`) is unchanged and still passes the contrast check.

## Type
Wordmark: Inter Display Medium, lowercase "offerlane", tracking -2 %. In running text the name is written "Offerlane".

## Using it
- Keep clear space around the mark equal to the height of the dot.
- Smallest sizes: mark alone 16 px, wordmark 96 px wide.
- Do not recolour the lanes, add shadows or outlines, stretch or rotate the mark, or place it on a busy photo.
- On light backgrounds use the light files; on dark backgrounds use the dark files.

## Regenerating
`Branding/source/build_logo.py` rebuilds the SVGs. Raster sizes (app icon set, extension, Windows, Android, web) are rendered from those SVGs at the size each platform asks for: render the SVG in a browser at the target width and keep the background transparent.
