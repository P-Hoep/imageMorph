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
