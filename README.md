<p align="center">
  <img src="brand/imagemorph-icon.svg" width="112" alt="imagemorph logo" />
</p>

<h1 align="center">imagemorph</h1>

<p align="center"><strong>Every pixel, rearranged.</strong></p>

imagemorph is a pixel-rearrangement image morphing studio. It transforms one image into another by **moving the source image's pixels** — every pixel in the result comes from the source, mapped 1-to-1 (bijectively) onto the target — and animates the journey with a range of motion styles.

**Try it live:** <https://imagemorph.pages.dev> (hosted on Cloudflare Pages)

## Features

- **Bijective pixel morphing** — a source image is rebuilt to look like a target image using only its own pixels.
- **Multiple solvers** — fast coarse-to-fine genetic pairwise swapping, perceptual luminance/chroma sorting, and a WebGPU compute solver.
- **Proximity control** — tune how strongly pixels resist moving far, from a full target match to a subtle morph where most of the source stays anchored.
- **Edge-guided mapping** — Sobel edge detection to preserve structure.
- **Animation styles** — fluid, vortex, black hole, wave, gravity and more, with looping and boomerang playback.
- **Live Draw Mode** — draw on a canvas and watch pixels rearrange in real time.
- **Video Pixel-Shift Studio** — rebuild every frame of a video from the pixels of its first frame (or a custom palette image).
- **Export** — GIF and WebM export from the browser.

## Project layout

| Path | Description |
| --- | --- |
| `index.html`, `video.html`, `styles.css`, `src/` | Browser version of the studio (image morphing + video studio) |
| `server.js` | Minimal static file server for local development |
| `brand/` | Logo files, brand board, FigCraft source and the brand guide — see [`brand/BRAND.md`](brand/BRAND.md) |
| `rust-app/` | Native macOS desktop app (Rust + Tauri v2 + Metal via `wgpu`) with a built-in MCP server — see [`rust-app/README.md`](rust-app/README.md) |

## Running the web app

Requires Node.js.

```bash
npm start
```

Then open <http://localhost:3000> (set `PORT` to use a different port). The video studio is at `/video.html`.

## Running the native macOS app

```bash
cd rust-app/src-tauri
cargo run --release
```

See [`rust-app/README.md`](rust-app/README.md) for building a `.app`/`.dmg` bundle and for setting up the MCP server.

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
