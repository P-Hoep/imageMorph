# imagemorph brand system

![Brand board](brand-board.png)

## Idea

**Every pixel, rearranged.** imagemorph never paints anything new: it moves the pixels of one image until they become another. The brand shows that one idea everywhere: a grid of warm pixels holding a shape, and one pixel in flight.

## Name and wordmark

- The product is written **imagemorph**, all lowercase, one word.
- In the wordmark, `image` is set in Bone and `morph` in Ember (Inter Bold, tracking around −4%).
- Use "imagemorph video" for the video studio. Don't write "ImageMorph Studio" or "Video Pixel-Shift".

## Logo

| File | Use |
| --- | --- |
| `imagemorph-icon.svg` | App icon, favicon, avatar (mark on an Ink tile) |
| `imagemorph-mark.svg` | Mark on its own, for dark backgrounds |
| `imagemorph-lockup.svg` | Mark plus wordmark, for headers and docs |
| `../favicon.svg`, `../apple-touch-icon.png`, `../og-image.png` | Web icons and the social share image |
| `../rust-app/src-tauri/icons/icon.png` | macOS app icon (512 px) |
| `imagemorph-brand.figcraft` | Source file (FigCraft): logo, brand board, OG image |

**How the mark is built:** a 7 × 7 grid of rounded pixels. The left edge is square and the right edge is round, so one shape is visibly turning into another. Each column shifts from Ember to Amber. One pixel has left its slot at the top and is flying out, turning Mint on the way.

- Keep clear space around the mark of at least one pixel cell (about ⅛ of the mark's width).
- Don't recolor the grid, add effects, or move the pixel in flight.
- At 16–24 px, use the icon (on its tile) instead of the bare mark.

## Color

| Token | Hex | Role |
| --- | --- | --- |
| Ink 950 | `#0C0B0E` | Page background |
| Ink 900 | `#15141A` | Panels |
| Ink 800 | `#1E1C24` | Inputs, raised surfaces |
| Ink 700 | `#2C2A33` | Lines, selected segment |
| Ash | `#A39EAB` | Secondary text |
| Bone | `#F4F0EA` | Primary text, active nav |
| **Ember** | `#FF5A36` | Primary action, selection, *source* |
| Amber | `#FFB224` | Values, links, focus ring |
| Mint | `#3CE0B0` | *Target*, live/GPU status |

Rules:
- Use **one Ember action per view** (for example "Record video"). Other actions are ghost or outline buttons.
- Ember always means *source* and Mint always means *target*. This holds for tags, library buttons and the logo.
- Text on Ember is dark (`#1A0904`), not white, so it passes AA contrast.

## Type

- **Inter** (400/500/600/700) for all interface text and the wordmark.
- **JetBrains Mono** (500/600) for numbers, readouts, badges and section labels (small caps with wide tracking).
- Write labels in sentence case, short and plain: *Solver*, *Motion*, *Look*, *Presets*.

All of these are CSS custom properties at the top of `styles.css`.

---

# UI analysis (Dec 2026)

This is a review of the studio as it was before the rebrand, with what changed and what's still open.

### What was wrong

1. **Generic identity.** The indigo-to-cyan gradients, glassy panels and a logo of four colored squares looked like every AI dashboard template. Nothing connected the look to what the product does.
2. **Too many accent colors.** Indigo, cyan, sky blue, green, pink and yellow all marked "active" or "important" in different places, so nothing stood out.
3. **Competing calls to action.** The header had three equally loud export buttons (Snapshot PNG, Export GIF, Record WebM), each in a different style.
4. **Header broke on the video page.** The long subtitle ("Every Frame Built Exclusively From Frame 1's Pixels") pushed the header onto two rows even at 1440 px.
5. **Jargon labels.** "Pixel Assignment Solver", "Visual Polish", "Quick Vibe Presets", "Re-Solve Video Pixel-Shift" and "Morph Studio / Live Draw Mode" were long and mixed Title Case with marketing words.
6. **Missing basics.** The favicon returned a 404, and there was no meta description, share image or theme color.
7. **Mixed icons.** Emoji (🎲, ⇅) sat next to Unicode transport glyphs and plain text links.
8. **Numbers jumped around.** Live stats and slider values were in the proportional UI font, so they shifted as they updated.
9. **Cramped preset grid.** Video presets were in 4 columns, so most names wrapped onto three lines.

### What changed

- New name treatment (**imagemorph**), logo, app icon, favicon and share image, all built from the "pixel in flight" idea.
- A warm Ink/Ember palette with clear meanings for each color: Ember = action and source, Mint = target and live, Amber = values.
- One primary action per header. PNG and GIF exports are secondary buttons.
- Header shortened to "Every pixel, rearranged." and "Every frame, from frame one." The subtitle hides below 1380 px, so the header stays on one row.
- Labels simplified: Image / Video, Morph / Draw, Solver, Motion, Look, Presets, Shuffle, Swap, Recompute mapping.
- Inter plus JetBrains Mono, with tabular mono numbers for stats, slider values and the scrubber.
- Selected states use one consistent style: a Bone pill for navigation and tabs, an Ember outline for cards and chips, a raised Ink segment for segmented controls.
- Added a visible focus ring (Amber) for keyboard users.
- Video presets now use 3 columns.

### Still open (recommended next steps)

- **Disclosure for advanced controls.** The left panel still shows every solver option at once. Put *Max resolution*, *Solver quality*, *Image crop* and *Keep similar pixels still* behind an "Advanced" toggle.
- **Mode list scrolling.** The Motion list scrolls inside a fixed 455 px box. Consider a compact two-line card or a filter by badge (Physics, Smooth, Edge…).
- **Empty and first-run state.** A short first-visit hint ("Drop two images, press play") would help new users more than the preset demo alone.
- **Icon set.** Replace the Unicode transport glyphs (▶ ⏮ ⇄) with a small SVG icon set so they render the same on every OS.
- **Mobile.** Below 820 px the panels stack under the canvas. The transport bar should stick to the bottom on phones.
- **Self-host fonts** for the native app, which can run offline. It currently falls back to system fonts when Google Fonts can't be reached.
