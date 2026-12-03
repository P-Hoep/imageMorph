# ImageMorph Studio — Native macOS App (Rust + Tauri v2 + Metal)

A native macOS desktop version of **ImageMorph Studio** built with **Rust**, **Tauri v2**, **Apple Metal (`wgpu`)** compute shaders, and **Rayon** multi-core CPU parallelism.

## Architecture
- **`src-tauri/src/solver_gpu.rs`**: Native Apple Metal (`wgpu` 24) WGSL compute shader engine executing race-free disjoint strided pairwise swaps + GPU-side permutation inversion up to `1024×1024` (1MP) and native-aspect rectangular videos.
- **`src-tauri/src/solver_cpu.rs`**: Multi-core `rayon` parallel fallback + instant perceptual luminance/chroma sorter.
- **`src-tauri/src/gif_export.rs`**: Native Rust GIF89a looping & boomerang encoder (`gif` crate).
- **`src-tauri/src/lib.rs`**: Tauri v2 window host & IPC commands (`get_backend_info`, `solve_image_native`, `solve_video_native`, `encode_gif_native`).
- **`frontend/`**: Full Image Morph Studio (20 animation modes, Live Draw Mode, GPU Voronoi) + Video Pixel-Shift Studio (14 liquid/inertia interpolation styles, custom palette image, audio-synced WebM export) wired to Rust via `src/nativeBridge.js`.

## Run on macOS
```bash
cd rust-app/src-tauri
cargo run --release
```

## Build a macOS `.app` / `.dmg` Bundle
If you have the Tauri CLI installed (`cargo install tauri-cli`):
```bash
cd rust-app/src-tauri
cargo tauri build
```
The compiled macOS `.app` and `.dmg` will be created in `rust-app/src-tauri/target/release/bundle/`.

## MCP Server Support (`imagemorph-mcp` / `--mcp`)
The Rust app includes a full **Model Context Protocol (MCP 2024-11-05)** stdio JSON-RPC server exposing **10 tools**, **3 resources**, and **3 prompts** powered by native Apple Metal (`wgpu`) + Rayon:

```bash
# Build the standalone headless MCP server binary
cd rust-app/src-tauri
cargo build --release --bin imagemorph-mcp
```

Add to your MCP client config (Antigravity, Claude Desktop, Cursor, etc.):
```json
{
  "mcpServers": {
    "imagemorph": {
      "command": "/path/to/imageMorph/rust-app/src-tauri/target/release/imagemorph-mcp"
    }
  }
}
```
Replace `/path/to/imageMorph` with the absolute path to your clone of this repository.
*(Or invoke the main binary with `"args": ["--mcp"]`.)*

### Exposed MCP Tools
1. `get_engine_info` — Inspect Metal GPU adapter, FFmpeg availability, CPU cores, and resolution limits
2. `list_animation_styles` — List all animation styles, Sobel edge behaviors, and subtlety presets
3. `analyze_images` — Compute dimensions, luminance overlap, and Sobel edge density
4. `morph_images_to_gif` — End-to-end bijective morph + headless renderer → looping or boomerang `.gif`
5. `morph_images_to_video` — Generate an `.mp4` (H.264) or `.webm` (VP9) video morphing from a start image to an end image
6. `transform_video` — Transform any input video (`.mp4`/`.mov`/`.webm`) so every frame is reconstructed strictly from Frame 1 (or an optional custom palette image), preserving native aspect ratio & original audio
7. `render_morph_frame` — Render a single PNG frame at any progress `t ∈ [0, 1]`
8. `morph_sequence_to_gif` — Chain 2+ images into a multi-stage looping GIF conserving Image 1's pixels
9. `compute_edge_map` — Generate a 3×3 Sobel edge visualization PNG
10. `generate_preset_image` — Render procedural artwork PNGs (`sunset`, `vortex`, `bauhaus`, `synthwave`)
11. `benchmark_solver` — Live Metal GPU vs. Rust CPU benchmark
12. `compute_pixel_mapping` — Export raw bijective pixel permutation JSON

