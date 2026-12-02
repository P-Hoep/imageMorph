//! Extensive Model Context Protocol (MCP) JSON-RPC 2.0 Server (stdio transport)
//! for ImageMorph Studio (Rust + Apple Metal `wgpu` + Rayon).
//!
//! Exposes:
//!  - 10 Tools (solve, morph to GIF, render single PNG frame, multi-image sequence GIF,
//!    Sobel edge map, preset generator, image analyzer, GPU/CPU benchmark, pixel mapping export,
//!    engine & style discovery)
//!  - 3 Resources (`imagemorph://engine/status`, `imagemorph://catalog/styles`, `imagemorph://docs/usage`)
//!  - 3 Prompts (`create_obamify_boomerang`, `create_subtle_morph`, `create_edge_guided_morph`)

use crate::gif_export::encode_looping_gif;
use crate::solver_cpu::{solve_image_cpu, solve_image_sort, solve_video_cpu};
use crate::solver_gpu::{GpuSolverEngine, ImageSolveOutput};
use image::{imageops::FilterType, DynamicImage, Rgba, RgbaImage};
use serde_json::{json, Value};
use std::fs;
use std::io::{self, BufRead, Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Instant;

const PROTOCOL_VERSION: &str = "2024-11-05";
const SERVER_NAME: &str = "imagemorph-studio-mcp";
const SERVER_VERSION: &str = "1.0.0";

pub struct McpServer {
    gpu: Option<GpuSolverEngine>,
    cpu_cores: usize,
}

impl McpServer {
    pub fn new() -> Self {
        let gpu = GpuSolverEngine::try_new();
        let cpu_cores = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4);
        Self { gpu, cpu_cores }
    }

    pub fn run_stdio(&self) {
        let stdin = io::stdin();
        let stdout = io::stdout();
        let mut out = io::BufWriter::new(stdout.lock());

        for line_res in stdin.lock().lines() {
            let line = match line_res {
                Ok(l) => l,
                Err(_) => break,
            };
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }

            let req: Value = match serde_json::from_str(trimmed) {
                Ok(v) => v,
                Err(e) => {
                    let err_resp = json!({
                        "jsonrpc": "2.0",
                        "id": Value::Null,
                        "error": { "code": -32700, "message": format!("Parse error: {e}") }
                    });
                    let _ = writeln!(out, "{err_resp}");
                    let _ = out.flush();
                    continue;
                }
            };

            let id = req.get("id").cloned();
            let method = req.get("method").and_then(|m| m.as_str()).unwrap_or("");
            let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

            // Notifications have no `id` and expect no response
            if id.is_none() || method.starts_with("notifications/") {
                continue;
            }
            let id = id.unwrap();

            let response = match method {
                "initialize" => self.handle_initialize(&id),
                "ping" => json!({ "jsonrpc": "2.0", "id": id, "result": {} }),
                "tools/list" => json!({ "jsonrpc": "2.0", "id": id, "result": { "tools": tool_schemas() } }),
                "tools/call" => self.handle_tool_call(&id, &params),
                "resources/list" => json!({ "jsonrpc": "2.0", "id": id, "result": { "resources": resource_list() } }),
                "resources/read" => self.handle_resource_read(&id, &params),
                "prompts/list" => json!({ "jsonrpc": "2.0", "id": id, "result": { "prompts": prompt_list() } }),
                "prompts/get" => self.handle_prompt_get(&id, &params),
                _ => json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": { "code": -32601, "message": format!("Method not found: {method}") }
                }),
            };

            let _ = writeln!(out, "{response}");
            let _ = out.flush();
        }
    }

    fn handle_initialize(&self, id: &Value) -> Value {
        json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "protocolVersion": PROTOCOL_VERSION,
                "capabilities": {
                    "tools": { "listChanged": false },
                    "resources": { "subscribe": false, "listChanged": false },
                    "prompts": { "listChanged": false }
                },
                "serverInfo": {
                    "name": SERVER_NAME,
                    "version": SERVER_VERSION
                }
            }
        })
    }

    fn handle_resource_read(&self, id: &Value, params: &Value) -> Value {
        let uri = params.get("uri").and_then(|u| u.as_str()).unwrap_or("");
        match uri {
            "imagemorph://engine/status" => {
                let info = self.engine_status_json();
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "contents": [{
                            "uri": uri,
                            "mimeType": "application/json",
                            "text": serde_json::to_string_pretty(&info).unwrap_or_default()
                        }]
                    }
                })
            }
            "imagemorph://catalog/styles" => {
                let catalog = styles_catalog_json();
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "contents": [{
                            "uri": uri,
                            "mimeType": "application/json",
                            "text": serde_json::to_string_pretty(&catalog).unwrap_or_default()
                        }]
                    }
                })
            }
            "imagemorph://docs/usage" => {
                let doc = "# ImageMorph Studio MCP Server\n\n\
                Native Rust + Apple Metal (`wgpu`) + Rayon bijective pixel-rearrangement engine.\n\n\
                ## Common Workflows\n\
                1. **Obamify Boomerang GIF**: Call `morph_images_to_gif` with `source_path`, `target_path`, `output_path`, `boomerang: true`, `style: \"vortex\"` (or `\"fluid\"`, `\"blackhole\"`, `\"wave\"`, `\"gravity\"`).\n\
                2. **Subtle Hybrid Morph**: Set `proximity_weight: 0.75` and `move_threshold: 0.32` so similar pixels stay anchored.\n\
                3. **Sobel Edge-Guided Particles**: Set `edge_influence: 0.75` and `edge_behavior: \"contour\" | \"stagger\" | \"glow\"`.\n\
                4. **Multi-Image Sequence**: Call `morph_sequence_to_gif` with 2+ images to conserve Image 1's pixels across the whole sequence.\n";
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "contents": [{
                            "uri": uri,
                            "mimeType": "text/markdown",
                            "text": doc
                        }]
                    }
                })
            }
            _ => json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": -32602, "message": format!("Unknown resource URI: {uri}") }
            }),
        }
    }

    fn handle_prompt_get(&self, id: &Value, params: &Value) -> Value {
        let name = params.get("name").and_then(|n| n.as_str()).unwrap_or("");
        let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
        let src = args.get("source_path").and_then(|v| v.as_str()).unwrap_or("<source.png>");
        let tgt = args.get("target_path").and_then(|v| v.as_str()).unwrap_or("<target.png>");
        let out = args.get("output_path").and_then(|v| v.as_str()).unwrap_or("<output.gif>");

        let (desc, text) = match name {
            "create_obamify_boomerang" => (
                "Create an Obamify-style bijective pixel-rearrangement boomerang GIF",
                format!(
                    "Use `morph_images_to_gif` to transform `{src}` into `{tgt}` and save a seamless boomerang GIF at `{out}`. \
                     Use `resolution: 128`, `algorithm: \"genetic\"`, `proximity_weight: 0.18`, `style: \"vortex\"`, `boomerang: true`, `fps: 20`, `hold_sec: 0.6`."
                ),
            ),
            "create_subtle_morph" => (
                "Create a subtle high-proximity morph where most source pixels stay anchored",
                format!(
                    "Use `morph_images_to_gif` on `{src}` -> `{tgt}` -> `{out}` with `resolution: 192`, `proximity_weight: 0.76`, `move_threshold: 0.34`, `style: \"direct\"`, `boomerang: true`."
                ),
            ),
            "create_edge_guided_morph" => (
                "Create a Sobel contour-guided particle morph animation",
                format!(
                    "First inspect `{src}` and `{tgt}` with `analyze_images`, then call `morph_images_to_gif` to `{out}` with `style: \"wave\"`, `edge_influence: 0.85`, `edge_behavior: \"stagger\"`, `boomerang: true`."
                ),
            ),
            _ => {
                return json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "error": { "code": -32602, "message": format!("Unknown prompt: {name}") }
                });
            }
        };

        json!({
            "jsonrpc": "2.0",
            "id": id,
            "result": {
                "description": desc,
                "messages": [{
                    "role": "user",
                    "content": { "type": "text", "text": text }
                }]
            }
        })
    }

    fn handle_tool_call(&self, id: &Value, params: &Value) -> Value {
        let name = params.get("name").and_then(|n| n.as_str()).unwrap_or("");
        let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));

        let result = match name {
            "get_engine_info" => Ok(self.engine_status_json()),
            "list_animation_styles" => Ok(styles_catalog_json()),
            "analyze_images" => self.tool_analyze_images(&args),
            "morph_images_to_gif" => self.tool_morph_images_to_gif(&args),
            "morph_images_to_video" => self.tool_morph_images_to_video(&args),
            "transform_video" => self.tool_transform_video(&args),
            "render_morph_frame" => self.tool_render_morph_frame(&args),
            "morph_sequence_to_gif" => self.tool_morph_sequence_to_gif(&args),
            "compute_edge_map" => self.tool_compute_edge_map(&args),
            "generate_preset_image" => self.tool_generate_preset_image(&args),
            "benchmark_solver" => self.tool_benchmark_solver(&args),
            "compute_pixel_mapping" => self.tool_compute_pixel_mapping(&args),
            _ => Err(format!("Unknown tool: {name}")),
        };

        match result {
            Ok(val) => json!({
                "jsonrpc": "2.0",
                "id": id,
                "result": {
                    "content": [{
                        "type": "text",
                        "text": serde_json::to_string_pretty(&val).unwrap_or_default()
                    }],
                    "isError": false
                }
            }),
            Err(msg) => json!({
                "jsonrpc": "2.0",
                "id": id,
                "result": {
                    "content": [{ "type": "text", "text": msg }],
                    "isError": true
                }
            }),
        }
    }

    fn engine_status_json(&self) -> Value {
        json!({
            "server": SERVER_NAME,
            "version": SERVER_VERSION,
            "has_metal_gpu": self.gpu.is_some(),
            "metal_adapter": self.gpu.as_ref().map(|g| g.adapter_name.clone()),
            "has_ffmpeg": find_binary("ffmpeg").is_some(),
            "cpu_cores": self.cpu_cores,
            "max_resolution": 1024,
            "hybrid_threshold": 96,
            "algorithms": ["genetic", "sort"],
            "edge_behaviors": ["contour", "stagger", "glow"]
        })
    }

    fn solve_hybrid(
        &self,
        width: u32,
        height: u32,
        src: &[u8],
        dst: &[u8],
        algorithm: &str,
        proximity_weight: f32,
        move_threshold: f32,
        quality: &str,
    ) -> ImageSolveOutput {
        let count = (width as usize) * (height as usize);
        if algorithm == "sort" {
            solve_image_sort(width, height, src, dst, proximity_weight)
        } else if count <= 96 * 96 {
            solve_image_cpu(width, height, src, dst, proximity_weight, move_threshold, quality)
        } else if let Some(gpu) = self.gpu.as_ref() {
            gpu.solve_image(width, height, src, dst, proximity_weight, move_threshold, quality)
        } else {
            solve_image_cpu(width, height, src, dst, proximity_weight, move_threshold, quality)
        }
    }

    fn tool_analyze_images(&self, args: &Value) -> Result<Value, String> {
        let src_path = req_str(args, "source_path")?;
        let tgt_path = req_str(args, "target_path")?;
        let sample_size = opt_u32(args, "resolution", 128).clamp(32, 512);
        let crop_mode = opt_str(args, "crop_mode", "cover");

        let (src_img, sw, sh) = load_image_info(src_path)?;
        let (tgt_img, tw, th) = load_image_info(tgt_path)?;
        let src_rgba = sample_image_rgba(&src_img, sample_size, sample_size, crop_mode);
        let tgt_rgba = sample_image_rgba(&tgt_img, sample_size, sample_size, crop_mode);

        let (src_luma, src_edge) = analyze_luma_and_edge(&src_rgba, sample_size, sample_size);
        let (tgt_luma, tgt_edge) = analyze_luma_and_edge(&tgt_rgba, sample_size, sample_size);

        Ok(json!({
            "source": {
                "path": src_path,
                "original_dimensions": [sw, sh],
                "mean_luminance": (src_luma * 100.0).round() / 100.0,
                "edge_density": (src_edge * 100.0).round() / 100.0
            },
            "target": {
                "path": tgt_path,
                "original_dimensions": [tw, th],
                "mean_luminance": (tgt_luma * 100.0).round() / 100.0,
                "edge_density": (tgt_edge * 100.0).round() / 100.0
            },
            "luminance_delta": ((src_luma - tgt_luma).abs() * 100.0).round() / 100.0,
            "recommended_resolution": 128
        }))
    }

    fn tool_morph_images_to_gif(&self, args: &Value) -> Result<Value, String> {
        let src_path = req_str(args, "source_path")?;
        let tgt_path = req_str(args, "target_path")?;
        let out_path = req_str(args, "output_path")?;

        let size = opt_u32(args, "resolution", 128).clamp(32, 512);
        let out_size = opt_u32(args, "output_size", 384).clamp(64, 768) as u16;
        let algorithm = opt_str(args, "algorithm", "genetic");
        let quality = opt_str(args, "quality", "balanced");
        let crop_mode = opt_str(args, "crop_mode", "cover");
        let style = opt_str(args, "style", "vortex");
        let proximity = opt_f32(args, "proximity_weight", 0.18).clamp(0.0, 1.0);
        let move_thresh = opt_f32(args, "move_threshold", 0.0).clamp(0.0, 1.0);
        let edge_inf = opt_f32(args, "edge_influence", 0.0).clamp(0.0, 1.0);
        let edge_beh = opt_str(args, "edge_behavior", "contour");
        let fps = opt_u32(args, "fps", 18).clamp(6, 30);
        let duration_sec = opt_f32(args, "duration_sec", 2.2).clamp(0.6, 8.0);
        let hold_sec = opt_f32(args, "hold_sec", 0.6).clamp(0.0, 2.5);
        let boomerang = opt_bool(args, "boomerang", true);

        let (src_img, _, _) = load_image_info(src_path)?;
        let (tgt_img, tw, th) = load_image_info(tgt_path)?;
        let aspect = (tw as f64 / th.max(1) as f64).clamp(0.25, 4.0);
        let (grid_w, grid_h) = fit_even_dims(size, aspect);
        let (out_w, out_h) = fit_even_dims(out_size as u32, aspect);

        let src_rgba = sample_image_rgba(&src_img, grid_w, grid_h, crop_mode);
        let tgt_rgba = sample_image_rgba(&tgt_img, grid_w, grid_h, crop_mode);

        let solved = self.solve_hybrid(grid_w, grid_h, &src_rgba, &tgt_rgba, algorithm, proximity, move_thresh, quality);
        let edges = if edge_inf > 0.001 {
            Some(compute_sobel_field(grid_w, grid_h, &src_rgba, Some(&tgt_rgba), Some(&solved.source_to_target)))
        } else {
            None
        };

        let steps = ((duration_sec * fps as f32).round() as usize).clamp(10, 120);
        let delay_cs = (100u16 / fps as u16).max(2);
        let hold_cs = ((hold_sec * 100.0).round() as u16).max(delay_cs);

        let mut unique_frames = Vec::with_capacity(steps + 1);
        for i in 0..=steps {
            let t = i as f32 / steps as f32;
            let frame = render_morph_frame_rgba(
                grid_w,
                grid_h,
                out_w,
                out_h,
                &src_rgba,
                &solved.source_to_target,
                &solved.snapshots,
                t,
                style,
                edges.as_ref(),
                edge_inf,
                edge_beh,
            );
            unique_frames.push(frame);
        }

        let mut frame_order = Vec::new();
        let mut delays_cs = Vec::new();
        for i in 0..=steps {
            frame_order.push(i);
            delays_cs.push(if i == 0 || i == steps { hold_cs } else { delay_cs });
        }
        if boomerang {
            for i in (1..steps).rev() {
                frame_order.push(i);
                delays_cs.push(delay_cs);
            }
        }

        let gif_bytes = encode_looping_gif(out_w as u16, out_h as u16, unique_frames, &frame_order, &delays_cs)?;
        if let Some(parent) = Path::new(out_path).parent() {
            if !parent.as_os_str().is_empty() {
                let _ = fs::create_dir_all(parent);
            }
        }
        fs::write(out_path, &gif_bytes).map_err(|e| format!("Failed writing GIF: {e}"))?;

        Ok(json!({
            "output_path": out_path,
            "bytes": gif_bytes.len(),
            "resolution": [grid_w, grid_h],
            "output_dimensions": [out_w, out_h],
            "total_frames": frame_order.len(),
            "boomerang": boomerang,
            "style": style,
            "engine": solved.engine,
            "solve_ms": solved.elapsed_ms,
            "moved_pct": ((solved.moved_count as f64 / (grid_w as f64 * grid_h as f64)) * 1000.0).round() / 10.0,
            "avg_rgb_error": (solved.avg_color_error * 10.0).round() / 10.0
        }))
    }

    fn tool_render_morph_frame(&self, args: &Value) -> Result<Value, String> {
        let src_path = req_str(args, "source_path")?;
        let tgt_path = req_str(args, "target_path")?;
        let out_path = req_str(args, "output_path")?;

        let size = opt_u32(args, "resolution", 128).clamp(32, 1024);
        let out_size = opt_u32(args, "output_size", 512).clamp(64, 1024);
        let progress = opt_f32(args, "progress", 0.5).clamp(0.0, 1.0);
        let algorithm = opt_str(args, "algorithm", "genetic");
        let quality = opt_str(args, "quality", "balanced");
        let crop_mode = opt_str(args, "crop_mode", "cover");
        let style = opt_str(args, "style", "direct");
        let proximity = opt_f32(args, "proximity_weight", 0.18).clamp(0.0, 1.0);
        let move_thresh = opt_f32(args, "move_threshold", 0.0).clamp(0.0, 1.0);
        let edge_inf = opt_f32(args, "edge_influence", 0.0).clamp(0.0, 1.0);
        let edge_beh = opt_str(args, "edge_behavior", "contour");

        let (src_img, _, _) = load_image_info(src_path)?;
        let (tgt_img, tw, th) = load_image_info(tgt_path)?;
        let aspect = (tw as f64 / th.max(1) as f64).clamp(0.25, 4.0);
        let (grid_w, grid_h) = fit_even_dims(size, aspect);
        let (out_w, out_h) = fit_even_dims(out_size, aspect);

        let src_rgba = sample_image_rgba(&src_img, grid_w, grid_h, crop_mode);
        let tgt_rgba = sample_image_rgba(&tgt_img, grid_w, grid_h, crop_mode);

        let solved = self.solve_hybrid(grid_w, grid_h, &src_rgba, &tgt_rgba, algorithm, proximity, move_thresh, quality);
        let edges = if edge_inf > 0.001 {
            Some(compute_sobel_field(grid_w, grid_h, &src_rgba, Some(&tgt_rgba), Some(&solved.source_to_target)))
        } else {
            None
        };

        let rgba = render_morph_frame_rgba(
            grid_w,
            grid_h,
            out_w,
            out_h,
            &src_rgba,
            &solved.source_to_target,
            &solved.snapshots,
            progress,
            style,
            edges.as_ref(),
            edge_inf,
            edge_beh,
        );
        save_rgba_png(out_path, out_w, out_h, &rgba)?;

        Ok(json!({
            "output_path": out_path,
            "progress": progress,
            "resolution": [grid_w, grid_h],
            "output_dimensions": [out_w, out_h],
            "engine": solved.engine,
            "solve_ms": solved.elapsed_ms,
            "avg_rgb_error": (solved.avg_color_error * 10.0).round() / 10.0
        }))
    }

    fn tool_morph_sequence_to_gif(&self, args: &Value) -> Result<Value, String> {
        let paths: Vec<String> = args
            .get("image_paths")
            .and_then(|v| v.as_array())
            .ok_or("Missing required array `image_paths` (need at least 2 paths)")?
            .iter()
            .filter_map(|v| v.as_str().map(String::from))
            .collect();
        if paths.len() < 2 {
            return Err("`image_paths` must contain at least 2 image paths".into());
        }
        let out_path = req_str(args, "output_path")?;
        let size = opt_u32(args, "resolution", 128).clamp(32, 384);
        let out_size = opt_u32(args, "output_size", 384).clamp(64, 512) as u16;
        let quality = opt_str(args, "quality", "balanced");
        let crop_mode = opt_str(args, "crop_mode", "cover");
        let proximity = opt_f32(args, "proximity_weight", 0.25).clamp(0.0, 1.0);
        let steps_per_transition = opt_u32(args, "steps_per_transition", 14).clamp(4, 40) as usize;
        let fps = opt_u32(args, "fps", 16).clamp(6, 30);

        let mut frames_rgba = Vec::with_capacity(paths.len());
        for p in &paths {
            let (img, _, _) = load_image_info(p)?;
            frames_rgba.push(sample_image_rgba(&img, size, size, crop_mode));
        }

        let solved = if let Some(gpu) = self.gpu.as_ref() {
            gpu.solve_video(size, size, &frames_rgba, None, false, proximity, quality)
        } else {
            solve_video_cpu(size, size, &frames_rgba, None, false, proximity, quality)
        };

        let delay_cs = (100u16 / fps as u16).max(2);
        let mut rendered = Vec::new();
        let mut delays = Vec::new();

        for seg in 0..solved.perms.len() - 1 {
            let a = &solved.perms[seg];
            let b = &solved.perms[seg + 1];
            for step in 0..steps_per_transition {
                let frac = step as f32 / steps_per_transition as f32;
                rendered.push(render_pair_rgba(size, out_size as u32, &frames_rgba[0], a, b, frac));
                delays.push(if step == 0 { delay_cs * 4 } else { delay_cs });
            }
        }
        // Final keyframe hold
        if let Some(last) = solved.perms.last() {
            rendered.push(render_pair_rgba(size, out_size as u32, &frames_rgba[0], last, last, 0.0));
            delays.push(delay_cs * 6);
        }

        let order: Vec<usize> = (0..rendered.len()).collect();
        let gif_bytes = encode_looping_gif(out_size, out_size, rendered, &order, &delays)?;
        fs::write(out_path, &gif_bytes).map_err(|e| format!("Failed writing sequence GIF: {e}"))?;

        Ok(json!({
            "output_path": out_path,
            "input_images": paths.len(),
            "total_gif_frames": order.len(),
            "bytes": gif_bytes.len(),
            "engine": solved.engine,
            "solve_ms": solved.elapsed_ms,
            "avg_rgb_error": (solved.avg_color_error * 10.0).round() / 10.0
        }))
    }

    fn tool_compute_edge_map(&self, args: &Value) -> Result<Value, String> {
        let src_path = req_str(args, "image_path")?;
        let out_path = req_str(args, "output_path")?;
        let size = opt_u32(args, "resolution", 256).clamp(32, 1024);
        let gain = opt_f32(args, "gain", 1.5).clamp(0.2, 5.0);

        let (img, _, _) = load_image_info(src_path)?;
        let rgba = sample_image_rgba(&img, size, size, "cover");
        let edges = compute_sobel_field(size, size, &rgba, None, None);

        let mut out_rgba = vec![0u8; (size * size * 4) as usize];
        for i in 0..(size * size) as usize {
            let v = (edges.mag[i] * gain * 255.0).clamp(0.0, 255.0) as u8;
            let o = i * 4;
            out_rgba[o] = (v as f32 * 0.25) as u8;
            out_rgba[o + 1] = (v as f32 * 0.85) as u8;
            out_rgba[o + 2] = v;
            out_rgba[o + 3] = 255;
        }
        save_rgba_png(out_path, size, size, &out_rgba)?;

        Ok(json!({
            "output_path": out_path,
            "dimensions": [size, size],
            "mean_edge_strength": (edges.mean_mag * 100.0).round() / 100.0
        }))
    }

    fn tool_generate_preset_image(&self, args: &Value) -> Result<Value, String> {
        let preset = opt_str(args, "preset", "sunset");
        let out_path = req_str(args, "output_path")?;
        let size = opt_u32(args, "size", 512).clamp(64, 1024);
        let rgba = generate_procedural_preset(preset, size);
        save_rgba_png(out_path, size, size, &rgba)?;
        Ok(json!({
            "output_path": out_path,
            "preset": preset,
            "dimensions": [size, size]
        }))
    }

    fn tool_benchmark_solver(&self, args: &Value) -> Result<Value, String> {
        let size = opt_u32(args, "resolution", 256).clamp(32, 1024);
        let quality = opt_str(args, "quality", "balanced");
        let src = generate_procedural_preset("sunset", size);
        let dst = generate_procedural_preset("vortex", size);

        let gpu_res = self.gpu.as_ref().map(|gpu| {
            let out = gpu.solve_image(size, size, &src, &dst, 0.2, 0.0, quality);
            json!({
                "engine": out.engine,
                "elapsed_ms": out.elapsed_ms,
                "avg_rgb_error": (out.avg_color_error * 10.0).round() / 10.0,
                "pixels_per_sec": ((size as f64 * size as f64) / (out.elapsed_ms.max(1) as f64 / 1000.0)).round()
            })
        });

        let t0 = Instant::now();
        let cpu_out = solve_image_cpu(size, size, &src, &dst, 0.2, 0.0, "fast");
        let cpu_ms = t0.elapsed().as_millis() as u64;

        Ok(json!({
            "resolution": [size, size],
            "pixels": size * size,
            "metal_gpu": gpu_res,
            "rust_cpu_fast": {
                "engine": cpu_out.engine,
                "elapsed_ms": cpu_ms,
                "avg_rgb_error": (cpu_out.avg_color_error * 10.0).round() / 10.0
            }
        }))
    }

    fn tool_compute_pixel_mapping(&self, args: &Value) -> Result<Value, String> {
        let src_path = req_str(args, "source_path")?;
        let tgt_path = req_str(args, "target_path")?;
        let out_path = req_str(args, "output_path")?;
        let size = opt_u32(args, "resolution", 128).clamp(32, 1024);
        let algorithm = opt_str(args, "algorithm", "genetic");
        let quality = opt_str(args, "quality", "balanced");
        let proximity = opt_f32(args, "proximity_weight", 0.18).clamp(0.0, 1.0);
        let move_thresh = opt_f32(args, "move_threshold", 0.0).clamp(0.0, 1.0);

        let (src_img, _, _) = load_image_info(src_path)?;
        let (tgt_img, tw, th) = load_image_info(tgt_path)?;
        let aspect = (tw as f64 / th.max(1) as f64).clamp(0.25, 4.0);
        let (grid_w, grid_h) = fit_even_dims(size, aspect);
        let src_rgba = sample_image_rgba(&src_img, grid_w, grid_h, "cover");
        let tgt_rgba = sample_image_rgba(&tgt_img, grid_w, grid_h, "cover");

        let solved = self.solve_hybrid(grid_w, grid_h, &src_rgba, &tgt_rgba, algorithm, proximity, move_thresh, quality);

        let payload = json!({
            "width": grid_w,
            "height": grid_h,
            "count": grid_w * grid_h,
            "engine": solved.engine,
            "elapsed_ms": solved.elapsed_ms,
            "avg_rgb_error": solved.avg_color_error,
            "moved_count": solved.moved_count,
            "source_to_target": solved.source_to_target
        });
        fs::write(out_path, serde_json::to_vec(&payload).unwrap())
            .map_err(|e| format!("Failed writing mapping JSON: {e}"))?;

        Ok(json!({
            "output_path": out_path,
            "dimensions": [grid_w, grid_h],
            "moved_count": solved.moved_count,
            "elapsed_ms": solved.elapsed_ms,
            "engine": solved.engine,
            "avg_rgb_error": (solved.avg_color_error * 10.0).round() / 10.0
        }))
    }

    /// Generate an MP4 or WebM video morphing from a start image to an end image.
    fn tool_morph_images_to_video(&self, args: &Value) -> Result<Value, String> {
        let ffmpeg = find_binary("ffmpeg")
            .ok_or("ffmpeg not found on PATH or /opt/homebrew/bin/ffmpeg")?;

        let src_path = req_str(args, "source_path")?;
        let tgt_path = req_str(args, "target_path")?;
        let out_path = req_str(args, "output_path")?;

        let size = opt_u32(args, "resolution", 128).clamp(32, 1024);
        let out_size = (opt_u32(args, "output_size", 512).clamp(64, 1080) & !1).max(64);
        let algorithm = opt_str(args, "algorithm", "genetic");
        let quality = opt_str(args, "quality", "balanced");
        let crop_mode = opt_str(args, "crop_mode", "cover");
        let style = opt_str(args, "style", "vortex");
        let proximity = opt_f32(args, "proximity_weight", 0.18).clamp(0.0, 1.0);
        let move_thresh = opt_f32(args, "move_threshold", 0.0).clamp(0.0, 1.0);
        let edge_inf = opt_f32(args, "edge_influence", 0.0).clamp(0.0, 1.0);
        let edge_beh = opt_str(args, "edge_behavior", "contour");
        let fps = opt_u32(args, "fps", 30).clamp(12, 60);
        let duration_sec = opt_f32(args, "duration_sec", 3.0).clamp(0.5, 15.0);
        let hold_sec = opt_f32(args, "hold_sec", 0.6).clamp(0.0, 3.0);
        let boomerang = opt_bool(args, "boomerang", false);

        let (src_img, _, _) = load_image_info(src_path)?;
        let (tgt_img, tw, th) = load_image_info(tgt_path)?;
        let aspect = (tw as f64 / th.max(1) as f64).clamp(0.25, 4.0);
        let (grid_w, grid_h) = fit_even_dims(size, aspect);
        let (out_w, out_h) = fit_even_dims(out_size, aspect);

        let src_rgba = sample_image_rgba(&src_img, grid_w, grid_h, crop_mode);
        let tgt_rgba = sample_image_rgba(&tgt_img, grid_w, grid_h, crop_mode);

        let solved = self.solve_hybrid(grid_w, grid_h, &src_rgba, &tgt_rgba, algorithm, proximity, move_thresh, quality);
        let edges = if edge_inf > 0.001 {
            Some(compute_sobel_field(grid_w, grid_h, &src_rgba, Some(&tgt_rgba), Some(&solved.source_to_target)))
        } else {
            None
        };

        if let Some(parent) = Path::new(out_path).parent() {
            if !parent.as_os_str().is_empty() {
                let _ = fs::create_dir_all(parent);
            }
        }

        let mut child = spawn_ffmpeg_encoder(&ffmpeg, out_w, out_h, fps, out_path, None, 0.0)?;
        let mut stdin = child.stdin.take().ok_or("Failed to open ffmpeg stdin")?;

        let morph_frames = ((duration_sec * fps as f32).round() as usize).max(10);
        let hold_frames = (hold_sec * fps as f32).round() as usize;

        let frame_start = render_morph_frame_rgba(
            grid_w, grid_h, out_w, out_h, &src_rgba, &solved.source_to_target, &solved.snapshots,
            0.0, style, edges.as_ref(), edge_inf, edge_beh,
        );
        let frame_end = render_morph_frame_rgba(
            grid_w, grid_h, out_w, out_h, &src_rgba, &solved.source_to_target, &solved.snapshots,
            1.0, style, edges.as_ref(), edge_inf, edge_beh,
        );

        let mut total_written = 0usize;
        for _ in 0..hold_frames {
            stdin.write_all(&frame_start).map_err(|e| format!("ffmpeg pipe error: {e}"))?;
            total_written += 1;
        }
        for i in 0..=morph_frames {
            let t = i as f32 / morph_frames as f32;
            let frame = render_morph_frame_rgba(
                grid_w, grid_h, out_w, out_h, &src_rgba, &solved.source_to_target, &solved.snapshots,
                t, style, edges.as_ref(), edge_inf, edge_beh,
            );
            stdin.write_all(&frame).map_err(|e| format!("ffmpeg pipe error: {e}"))?;
            total_written += 1;
        }
        for _ in 0..hold_frames {
            stdin.write_all(&frame_end).map_err(|e| format!("ffmpeg pipe error: {e}"))?;
            total_written += 1;
        }
        if boomerang {
            for i in (0..morph_frames).rev() {
                let t = i as f32 / morph_frames as f32;
                let frame = render_morph_frame_rgba(
                    grid_w, grid_h, out_w, out_h, &src_rgba, &solved.source_to_target, &solved.snapshots,
                    t, style, edges.as_ref(), edge_inf, edge_beh,
                );
                stdin.write_all(&frame).map_err(|e| format!("ffmpeg pipe error: {e}"))?;
                total_written += 1;
            }
        }

        drop(stdin);
        let output = child.wait_with_output().map_err(|e| format!("ffmpeg wait failed: {e}"))?;
        if !output.status.success() {
            return Err(format!("ffmpeg failed: {}", String::from_utf8_lossy(&output.stderr)));
        }

        let bytes = fs::metadata(out_path).map(|m| m.len()).unwrap_or(0);
        Ok(json!({
            "output_path": out_path,
            "bytes": bytes,
            "resolution": [grid_w, grid_h],
            "output_dimensions": [out_w, out_h],
            "fps": fps,
            "total_frames": total_written,
            "boomerang": boomerang,
            "style": style,
            "engine": solved.engine,
            "solve_ms": solved.elapsed_ms,
            "moved_pct": ((solved.moved_count as f64 / (grid_w as f64 * grid_h as f64)) * 1000.0).round() / 10.0,
            "avg_rgb_error": (solved.avg_color_error * 10.0).round() / 10.0
        }))
    }

    /// Transform an input video directly: every frame is built strictly by shifting Frame 1's
    /// (or an optional custom palette image's) exact pixels, preserving native aspect ratio & audio.
    fn tool_transform_video(&self, args: &Value) -> Result<Value, String> {
        let ffmpeg = find_binary("ffmpeg")
            .ok_or("ffmpeg not found on PATH or /opt/homebrew/bin/ffmpeg")?;
        let ffprobe = find_binary("ffprobe")
            .ok_or("ffprobe not found on PATH or /opt/homebrew/bin/ffprobe")?;

        let input_path = req_str(args, "input_video_path")?;
        let out_path = req_str(args, "output_path")?;
        let palette_path = args.get("palette_image_path").and_then(|v| v.as_str());
        let include_palette_intro = opt_bool(args, "include_palette_intro", false);

        let max_res = opt_u32(args, "max_resolution", 160).clamp(32, 1024);
        let out_max = opt_u32(args, "output_max_size", 512).clamp(128, 1080);
        let keyframe_fps = opt_u32(args, "keyframe_fps", 8).clamp(1, 30);
        let output_fps = opt_u32(args, "output_fps", 30).clamp(12, 60);
        let start_sec = opt_f32(args, "start_sec", 0.0).max(0.0);
        let proximity = opt_f32(args, "proximity_weight", 0.28).clamp(0.0, 1.0);
        let quality = opt_str(args, "quality", "balanced");
        let interp_style = opt_str(args, "interp_style", "smooth");
        let edge_inf = opt_f32(args, "edge_influence", 0.0).clamp(0.0, 1.0);
        let edge_beh = opt_str(args, "edge_behavior", "contour");
        let keep_audio = opt_bool(args, "keep_audio", true);

        let (vid_w, vid_h, vid_dur) = probe_video(&ffprobe, input_path)?;
        let avail_dur = (vid_dur - start_sec as f64).max(0.2);
        let duration_sec = args
            .get("duration_sec")
            .and_then(|v| v.as_f64())
            .map(|d| d.clamp(0.2, avail_dur))
            .unwrap_or(avail_dur);

        // Compute aspect-matched even grid & output dimensions
        let aspect = (vid_w as f64 / vid_h.max(1) as f64).clamp(0.25, 4.0);
        let (grid_w, grid_h) = fit_even_dims(max_res, aspect);
        let (out_w, out_h) = fit_even_dims(out_max, aspect);

        // Extract raw RGBA keyframes via ffmpeg pipe
        let frames_rgba = extract_video_frames_ffmpeg(
            &ffmpeg, input_path, grid_w, grid_h, keyframe_fps, start_sec as f64, duration_sec,
        )?;
        if frames_rgba.len() < 2 {
            return Err("Could not extract at least 2 keyframes from input video".into());
        }

        let palette_rgba = match palette_path {
            Some(p) => {
                let (img, _, _) = load_image_info(p)?;
                Some(sample_image_rgba(&img, grid_w, grid_h, "cover"))
            }
            None => None,
        };

        let count = (grid_w * grid_h) as usize;
        let solved = if count <= 96 * 96 {
            solve_video_cpu(
                grid_w, grid_h, &frames_rgba, palette_rgba.as_deref(),
                include_palette_intro, proximity, quality,
            )
        } else if let Some(gpu) = self.gpu.as_ref() {
            gpu.solve_video(
                grid_w, grid_h, &frames_rgba, palette_rgba.as_deref(),
                include_palette_intro, proximity, quality,
            )
        } else {
            solve_video_cpu(
                grid_w, grid_h, &frames_rgba, palette_rgba.as_deref(),
                include_palette_intro, proximity, quality,
            )
        };

        let conserved = palette_rgba.as_deref().unwrap_or(&frames_rgba[0]);
        let edges = if edge_inf > 0.001 {
            Some(compute_sobel_field(grid_w, grid_h, conserved, None, None))
        } else {
            None
        };

        if let Some(parent) = Path::new(out_path).parent() {
            if !parent.as_os_str().is_empty() {
                let _ = fs::create_dir_all(parent);
            }
        }

        let audio_src = if keep_audio { Some(input_path) } else { None };
        let mut child = spawn_ffmpeg_encoder(&ffmpeg, out_w, out_h, output_fps, out_path, audio_src, start_sec as f64)?;
        let mut stdin = child.stdin.take().ok_or("Failed to open ffmpeg stdin")?;

        let total_keyframes = solved.perms.len();
        let total_out_frames = ((duration_sec * output_fps as f64).round() as usize).max(2);
        let dt = 1.0 / output_fps as f32;

        // Stateful momentum buffers for liquid/syrup/drip/jelly styles
        let mut vx = vec![0f32; count];
        let mut vy = vec![0f32; count];
        let mut vvx = vec![0f32; count];
        let mut vvy = vec![0f32; count];
        for s in 0..count {
            let a = solved.perms[0][s];
            vx[s] = ((a % grid_w) as f32 + 0.5) / grid_w as f32;
            vy[s] = ((a / grid_w) as f32 + 0.5) / grid_h as f32;
        }

        for f in 0..total_out_frames {
            let playhead = (f as f32 / (total_out_frames - 1) as f32) * (total_keyframes - 1) as f32;
            let idx_a = (playhead.floor() as usize).min(total_keyframes - 2);
            let idx_b = (idx_a + 1).min(total_keyframes - 1);
            let frac = playhead - idx_a as f32;

            let frame = render_video_pair_rgba(
                grid_w, grid_h, out_w, out_h, conserved,
                &solved.perms[idx_a], &solved.perms[idx_b],
                frac, interp_style, dt, f as f32 * dt,
                &mut vx, &mut vy, &mut vvx, &mut vvy,
                edges.as_ref(), edge_inf, edge_beh,
            );
            stdin.write_all(&frame).map_err(|e| format!("ffmpeg pipe error: {e}"))?;
        }

        drop(stdin);
        let output = child.wait_with_output().map_err(|e| format!("ffmpeg wait failed: {e}"))?;
        if !output.status.success() {
            return Err(format!("ffmpeg encode failed: {}", String::from_utf8_lossy(&output.stderr)));
        }

        let bytes = fs::metadata(out_path).map(|m| m.len()).unwrap_or(0);
        Ok(json!({
            "output_path": out_path,
            "bytes": bytes,
            "source_dimensions": [vid_w, vid_h],
            "grid_dimensions": [grid_w, grid_h],
            "output_dimensions": [out_w, out_h],
            "keyframes_solved": total_keyframes,
            "output_frames": total_out_frames,
            "keyframe_fps": keyframe_fps,
            "output_fps": output_fps,
            "interp_style": interp_style,
            "custom_palette": palette_path,
            "kept_audio": keep_audio,
            "engine": solved.engine,
            "solve_ms": solved.elapsed_ms,
            "avg_rgb_error": (solved.avg_color_error * 10.0).round() / 10.0
        }))
    }
}

// --- Headless Sobel Edge Field + Multi-Style Rust Particle Renderer ---

struct SobelField {
    mag: Vec<f32>,
    tx: Vec<f32>,
    ty: Vec<f32>,
    mean_mag: f32,
}

fn compute_sobel_field(
    w: u32,
    h: u32,
    src_rgba: &[u8],
    dst_rgba: Option<&[u8]>,
    s2t: Option<&[u32]>,
) -> SobelField {
    let count = (w * h) as usize;
    let to_luma = |rgba: &[u8]| -> Vec<f32> {
        (0..count)
            .map(|i| {
                let o = i * 4;
                (0.299 * rgba[o] as f32 + 0.587 * rgba[o + 1] as f32 + 0.114 * rgba[o + 2] as f32) / 255.0
            })
            .collect()
    };
    let lsrc = to_luma(src_rgba);
    let ldst = dst_rgba.map(to_luma);

    let sample = |lum: &[f32], x: u32, y: u32| -> (f32, f32) {
        let xm = x.saturating_sub(1) as usize;
        let xp = (x + 1).min(w - 1) as usize;
        let ym = y.saturating_sub(1) as usize * w as usize;
        let y0 = y as usize * w as usize;
        let yp = (y + 1).min(h - 1) as usize * w as usize;
        let gx = -lum[ym + xm] + lum[ym + xp] - 2.0 * lum[y0 + xm] + 2.0 * lum[y0 + xp] - lum[yp + xm] + lum[yp + xp];
        let gy = -lum[ym + xm] - 2.0 * lum[ym + x as usize] - lum[ym + xp] + lum[yp + xm] + 2.0 * lum[yp + x as usize] + lum[yp + xp];
        (gx, gy)
    };

    let mut mag = vec![0f32; count];
    let mut tx = vec![0f32; count];
    let mut ty = vec![0f32; count];
    let mut sum = 0f32;

    for s in 0..count {
        let (mut gx, mut gy) = sample(&lsrc, s as u32 % w, s as u32 / w);
        if let (Some(ld), Some(map)) = (ldst.as_ref(), s2t) {
            let t = map[s];
            let (dgx, dgy) = sample(ld, t % w, t / w);
            gx = (gx + dgx) * 0.5;
            gy = (gy + dgy) * 0.5;
        }
        let m = (gx * gx + gy * gy).sqrt();
        let nm = (m * 1.45).min(1.0);
        mag[s] = nm;
        sum += nm;
        if m > 0.001 {
            tx[s] = -gy / m;
            ty[s] = gx / m;
        }
    }

    SobelField { mag, tx, ty, mean_mag: sum / count.max(1) as f32 }
}

fn ease_cubic(t: f32) -> f32 {
    let t = t.clamp(0.0, 1.0);
    if t < 0.5 { 4.0 * t * t * t } else { 1.0 - (-2.0 * t + 2.0).powi(3) / 2.0 }
}

#[allow(clippy::too_many_arguments)]
fn render_morph_frame_rgba(
    grid_w: u32,
    grid_h: u32,
    out_w: u32,
    out_h: u32,
    src_rgba: &[u8],
    s2t: &[u32],
    snapshots: &[Vec<u32>],
    t: f32,
    style: &str,
    edges: Option<&SobelField>,
    edge_inf: f32,
    edge_beh: &str,
) -> Vec<u8> {
    let count = (grid_w * grid_h) as usize;
    let mut out = vec![0u8; (out_w * out_h * 4) as usize];
    for p in out.chunks_exact_mut(4) {
        p[0] = 9; p[1] = 11; p[2] = 19; p[3] = 255;
    }

    let inv_w = 1.0 / grid_w as f32;
    let inv_h = 1.0 / grid_h as f32;
    let cell = ((out_w as f32 / grid_w as f32).max(out_h as f32 / grid_h as f32).ceil() as i32).max(1);
    let u = ease_cubic(t);
    let env = (std::f32::consts::PI * t).sin();

    // Draw stationary pixels first, moving pixels on top
    for pass_moving in [false, true] {
        for s in 0..count {
            let target = s2t[s] as usize;
            let is_moving = target != s;
            if is_moving != pass_moving {
                continue;
            }

            let sx = ((s as u32 % grid_w) as f32 + 0.5) * inv_w;
            let sy = ((s as u32 / grid_w) as f32 + 0.5) * inv_h;
            let tx = ((target as u32 % grid_w) as f32 + 0.5) * inv_w;
            let ty = ((target as u32 / grid_w) as f32 + 0.5) * inv_h;

            let (mut x, mut y) = if !is_moving {
                (sx, sy)
            } else {
                let seed = ((s.wrapping_mul(2654435761) & 0xffff) as f32) / 65535.0;
                match style {
                    "vortex" => {
                        let dx = tx - sx;
                        let dy = ty - sy;
                        let bend = (seed - 0.5) * 0.42 * env;
                        let bx = sx + dx * u - dy * bend;
                        let by = sy + dy * u + dx * bend;
                        let rx = bx - 0.5;
                        let ry = by - 0.5;
                        let r = (rx * rx + ry * ry).sqrt();
                        let ang = (-r * 1.45).exp() * env * 2.15;
                        (0.5 + rx * ang.cos() - ry * ang.sin(), 0.5 + rx * ang.sin() + ry * ang.cos())
                    }
                    "wave" => {
                        let delay = ((sx + sy) * 0.35 + ((sx - 0.5).hypot(sy - 0.5)) * 0.3) * 0.52;
                        let lu = ease_cubic((t - delay) / 0.48);
                        (sx + (tx - sx) * lu, sy + (ty - sy) * lu)
                    }
                    "gravity" => {
                        let delay = (1.0 - sy) * 0.22 + seed * 0.06;
                        let lt = ((t - delay) / (1.0 - delay)).clamp(0.0, 1.0);
                        let drop_y = (sy + (0.97 - sy) * 0.85).min(0.97);
                        let scat_x = (sx + (seed - 0.5) * 0.14).clamp(0.0, 1.0);
                        if lt < 0.45 {
                            let f = (lt / 0.45).powi(2);
                            (sx + (scat_x - sx) * f, sy + (drop_y - sy) * f)
                        } else {
                            let lu = ease_cubic((lt - 0.45) / 0.55);
                            (scat_x + (tx - scat_x) * lu, drop_y + (ty - drop_y) * lu)
                        }
                    }
                    "blackhole" => {
                        let bx = sx + (tx - sx) * u;
                        let by = sy + (ty - sy) * u;
                        let rx = bx - 0.5;
                        let ry = by - 0.5;
                        let r = rx.hypot(ry) + 1e-4;
                        let pull = env.powf(1.45);
                        let nr = r * (1.0 - pull * 0.82) + (0.06 + seed * 0.1) * (pull * 0.82);
                        let ang = ry.atan2(rx) + pull * (2.6 + 1.8 / (r + 0.18));
                        (0.5 + ang.cos() * nr, 0.5 + ang.sin() * nr)
                    }
                    "evolution" if snapshots.len() >= 2 => {
                        let segs = (snapshots.len() - 1) as f32;
                        let sc = t * segs;
                        let ia = (sc.floor() as usize).min(snapshots.len() - 2);
                        let ib = ia + 1;
                        let lu = ease_cubic(sc - ia as f32);
                        let a = snapshots[ia][s];
                        let b = snapshots[ib][s];
                        let ax = ((a % grid_w) as f32 + 0.5) * inv_w;
                        let ay = ((a / grid_w) as f32 + 0.5) * inv_h;
                        let bx = ((b % grid_w) as f32 + 0.5) * inv_w;
                        let by = ((b / grid_w) as f32 + 0.5) * inv_h;
                        (ax + (bx - ax) * lu, ay + (by - ay) * lu)
                    }
                    _ => (sx + (tx - sx) * u, sy + (ty - sy) * u),
                }
            };

            let so = s * 4;
            let (mut r, mut g, mut b) = (src_rgba[so] as f32, src_rgba[so + 1] as f32, src_rgba[so + 2] as f32);

            if let Some(ef) = edges {
                if edge_inf > 0.001 && env > 0.001 {
                    let m = ef.mag[s];
                    match edge_beh {
                        "stagger" if is_moving => {
                            let pull = (m - 0.25) * 0.55 * edge_inf * env;
                            if pull > 0.0 {
                                x += (tx - x) * pull;
                                y += (ty - y) * pull;
                            } else {
                                x += (sx - x) * (-pull * 0.65);
                                y += (sy - y) * (-pull * 0.65);
                            }
                        }
                        "glow" => {
                            let boost = m * 105.0 * edge_inf * env;
                            r = (r + boost).min(255.0);
                            g = (g + boost).min(255.0);
                            b = (b + boost).min(255.0);
                        }
                        _ if is_moving => {
                            let amp = 0.048 * edge_inf * env * m;
                            x += ef.tx[s] * amp;
                            y += ef.ty[s] * amp;
                        }
                        _ => {}
                    }
                }
            }

            let px = (x.clamp(0.0, 0.9999) * out_w as f32) as i32;
            let py = (y.clamp(0.0, 0.9999) * out_h as f32) as i32;
            let half = cell / 2;
            for dy in -half..=(cell - half - 1).max(0) {
                let yy = py + dy;
                if yy < 0 || yy >= out_h as i32 { continue; }
                for dx in -half..=(cell - half - 1).max(0) {
                    let xx = px + dx;
                    if xx < 0 || xx >= out_w as i32 { continue; }
                    let o = ((yy as u32 * out_w + xx as u32) * 4) as usize;
                    out[o] = r as u8;
                    out[o + 1] = g as u8;
                    out[o + 2] = b as u8;
                    out[o + 3] = 255;
                }
            }
        }
    }

    out
}

fn render_pair_rgba(size: u32, out_size: u32, frame0: &[u8], perm_a: &[u32], perm_b: &[u32], frac: f32) -> Vec<u8> {
    let count = (size * size) as usize;
    let mut out = vec![0u8; (out_size * out_size * 4) as usize];
    for p in out.chunks_exact_mut(4) {
        p[0] = 9; p[1] = 11; p[2] = 19; p[3] = 255;
    }
    let inv_s = 1.0 / size as f32;
    let cell = ((out_size as f32 / size as f32).ceil() as i32).max(1);
    let u = ease_cubic(frac);

    for s in 0..count {
        let a = perm_a[s];
        let b = perm_b[s];
        let ax = ((a % size) as f32 + 0.5) * inv_s;
        let ay = ((a / size) as f32 + 0.5) * inv_s;
        let bx = ((b % size) as f32 + 0.5) * inv_s;
        let by = ((b / size) as f32 + 0.5) * inv_s;
        let x = ax + (bx - ax) * u;
        let y = ay + (by - ay) * u;

        let px = (x.clamp(0.0, 0.9999) * out_size as f32) as i32;
        let py = (y.clamp(0.0, 0.9999) * out_size as f32) as i32;
        let so = s * 4;
        let half = cell / 2;
        for dy in -half..=(cell - half - 1).max(0) {
            let yy = py + dy;
            if yy < 0 || yy >= out_size as i32 { continue; }
            for dx in -half..=(cell - half - 1).max(0) {
                let xx = px + dx;
                if xx < 0 || xx >= out_size as i32 { continue; }
                let o = ((yy as u32 * out_size + xx as u32) * 4) as usize;
                out[o] = frame0[so];
                out[o + 1] = frame0[so + 1];
                out[o + 2] = frame0[so + 2];
                out[o + 3] = 255;
            }
        }
    }
    out
}

// --- FFmpeg / FFprobe Video Helpers + Rectangular Video Frame Renderer ---

fn find_binary(name: &str) -> Option<String> {
    let candidates = [
        name.to_string(),
        format!("/opt/homebrew/bin/{name}"),
        format!("/usr/local/bin/{name}"),
        format!("/usr/bin/{name}"),
    ];
    for c in candidates {
        if Command::new(&c)
            .arg("-version")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .is_ok()
        {
            return Some(c);
        }
    }
    None
}

fn fit_even_dims(max_dim: u32, aspect: f64) -> (u32, u32) {
    let (w, h) = if aspect >= 1.0 {
        (max_dim, ((max_dim as f64 / aspect).round() as u32).max(24))
    } else {
        (((max_dim as f64 * aspect).round() as u32).max(24), max_dim)
    };
    ((w & !1).max(24), (h & !1).max(24))
}

fn probe_video(ffprobe: &str, path: &str) -> Result<(u32, u32, f64), String> {
    let out = Command::new(ffprobe)
        .args([
            "-v", "error",
            "-select_streams", "v:0",
            "-show_entries", "stream=width,height:format=duration",
            "-of", "json",
            path,
        ])
        .output()
        .map_err(|e| format!("Failed running ffprobe: {e}"))?;
    if !out.status.success() {
        return Err(format!("ffprobe failed: {}", String::from_utf8_lossy(&out.stderr)));
    }
    let v: Value = serde_json::from_slice(&out.stdout)
        .map_err(|e| format!("Failed parsing ffprobe JSON: {e}"))?;
    let stream = v.get("streams").and_then(|s| s.get(0)).ok_or("No video stream found")?;
    let w = stream.get("width").and_then(|x| x.as_u64()).unwrap_or(512) as u32;
    let h = stream.get("height").and_then(|x| x.as_u64()).unwrap_or(512) as u32;
    let dur = v
        .get("format")
        .and_then(|f| f.get("duration"))
        .and_then(|d| d.as_str())
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(3.0);
    Ok((w, h, dur))
}

fn extract_video_frames_ffmpeg(
    ffmpeg: &str,
    path: &str,
    grid_w: u32,
    grid_h: u32,
    fps: u32,
    start_sec: f64,
    duration_sec: f64,
) -> Result<Vec<Vec<u8>>, String> {
    let mut cmd = Command::new(ffmpeg);
    cmd.args(["-v", "error"]);
    if start_sec > 0.001 {
        cmd.args(["-ss", &format!("{start_sec:.3}")]);
    }
    cmd.args([
        "-t", &format!("{duration_sec:.3}"),
        "-i", path,
        "-vf", &format!("fps={fps},scale={grid_w}:{grid_h}:flags=bilinear"),
        "-f", "rawvideo",
        "-pix_fmt", "rgba",
        "pipe:1",
    ])
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());

    let mut child = cmd.spawn().map_err(|e| format!("Failed spawning ffmpeg extract: {e}"))?;
    let mut stdout = child.stdout.take().ok_or("No ffmpeg stdout")?;
    let frame_bytes = (grid_w * grid_h * 4) as usize;
    let mut frames = Vec::new();
    loop {
        let mut buf = vec![0u8; frame_bytes];
        let mut read_total = 0;
        while read_total < frame_bytes {
            match stdout.read(&mut buf[read_total..]) {
                Ok(0) => break,
                Ok(n) => read_total += n,
                Err(e) => return Err(format!("ffmpeg read error: {e}")),
            }
        }
        if read_total < frame_bytes {
            break;
        }
        frames.push(buf);
    }
    let status = child.wait().map_err(|e| format!("ffmpeg extract wait failed: {e}"))?;
    if !status.success() && frames.is_empty() {
        return Err("ffmpeg frame extraction failed".into());
    }
    Ok(frames)
}

fn spawn_ffmpeg_encoder(
    ffmpeg: &str,
    out_w: u32,
    out_h: u32,
    fps: u32,
    out_path: &str,
    audio_source: Option<&str>,
    audio_start_sec: f64,
) -> Result<std::process::Child, String> {
    let is_webm = out_path.to_lowercase().ends_with(".webm");
    let mut cmd = Command::new(ffmpeg);
    cmd.args([
        "-y",
        "-v", "error",
        "-f", "rawvideo",
        "-pix_fmt", "rgba",
        "-s", &format!("{out_w}x{out_h}"),
        "-r", &fps.to_string(),
        "-i", "pipe:0",
    ]);

    if let Some(a_src) = audio_source {
        if audio_start_sec > 0.001 {
            cmd.args(["-ss", &format!("{audio_start_sec:.3}")]);
        }
        cmd.args(["-i", a_src, "-map", "0:v:0", "-map", "1:a:0?", "-shortest"]);
    }

    if is_webm {
        cmd.args(["-c:v", "libvpx-vp9", "-crf", "26", "-b:v", "0", "-pix_fmt", "yuv420p"]);
        if audio_source.is_some() {
            cmd.args(["-c:a", "libopus"]);
        }
    } else {
        cmd.args(["-c:v", "libx264", "-preset", "fast", "-crf", "19", "-pix_fmt", "yuv420p", "-movflags", "+faststart"]);
        if audio_source.is_some() {
            cmd.args(["-c:a", "aac", "-b:a", "160k"]);
        }
    }

    cmd.arg(out_path)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed spawning ffmpeg encoder: {e}"))
}

#[allow(clippy::too_many_arguments)]
fn render_video_pair_rgba(
    grid_w: u32,
    grid_h: u32,
    out_w: u32,
    out_h: u32,
    conserved: &[u8],
    perm_a: &[u32],
    perm_b: &[u32],
    frac: f32,
    style: &str,
    dt: f32,
    t_clock: f32,
    vx: &mut [f32],
    vy: &mut [f32],
    vvx: &mut [f32],
    vvy: &mut [f32],
    edges: Option<&SobelField>,
    edge_inf: f32,
    edge_beh: &str,
) -> Vec<u8> {
    let count = (grid_w * grid_h) as usize;
    let mut out = vec![0u8; (out_w * out_h * 4) as usize];
    for p in out.chunks_exact_mut(4) {
        p[0] = 9; p[1] = 11; p[2] = 19; p[3] = 255;
    }

    let inv_w = 1.0 / grid_w as f32;
    let inv_h = 1.0 / grid_h as f32;
    let cell = ((out_w as f32 / grid_w as f32).max(out_h as f32 / grid_h as f32).ceil() as i32).max(1);
    let u = if style == "linear" { frac.clamp(0.0, 1.0) } else { ease_cubic(frac) };
    let env = (std::f32::consts::PI * frac.clamp(0.0, 1.0)).sin();

    for s in 0..count {
        let a = perm_a[s];
        let b = perm_b[s];
        let ax = ((a % grid_w) as f32 + 0.5) * inv_w;
        let ay = ((a / grid_w) as f32 + 0.5) * inv_h;
        let bx = ((b % grid_w) as f32 + 0.5) * inv_w;
        let by = ((b / grid_w) as f32 + 0.5) * inv_h;
        let goal_x = ax + (bx - ax) * u;
        let goal_y = ay + (by - ay) * u;
        let seed = ((s.wrapping_mul(2654435761) & 0xffff) as f32) / 65535.0;

        let (mut x, mut y) = match style {
            "syrup" => {
                let follow = 1.0 - (-(2.4 + seed * 5.8) * dt).exp();
                vx[s] += (goal_x - vx[s]) * follow;
                vy[s] += (goal_y - vy[s]) * follow;
                (vx[s], vy[s])
            }
            "liquid" => {
                let damp = 0.05f32.powf(dt);
                let dx = goal_x - vx[s];
                let dy = goal_y - vy[s];
                let ang = ((vx[s] * 11.0 + t_clock * 2.4).sin() + (vy[s] * 11.0 - t_clock * 2.1).cos()) * std::f32::consts::PI;
                let swirl = (dx.hypot(dy) * 7.5).min(0.9);
                vvx[s] = (vvx[s] + (dx * 22.0 + ang.cos() * swirl) * dt) * damp;
                vvy[s] = (vvy[s] + (dy * 22.0 + ang.sin() * swirl) * dt) * damp;
                vx[s] = (vx[s] + vvx[s] * dt).clamp(0.0, 1.0);
                vy[s] = (vy[s] + vvy[s] * dt).clamp(0.0, 1.0);
                (vx[s], vy[s])
            }
            "jelly" => {
                let damp = 0.18f32.powf(dt);
                let k = 32.0 + seed * 18.0;
                vvx[s] = (vvx[s] + (goal_x - vx[s]) * k * dt) * damp;
                vvy[s] = (vvy[s] + (goal_y - vy[s]) * k * dt) * damp;
                vx[s] = (vx[s] + vvx[s] * dt).clamp(0.0, 1.0);
                vy[s] = (vy[s] + vvy[s] * dt).clamp(0.0, 1.0);
                (vx[s], vy[s])
            }
            "drip" => {
                let dx = goal_x - vx[s];
                let dy = goal_y - vy[s];
                let grav = (dx.hypot(dy) * 5.5).min(0.75) * (0.5 + seed);
                let follow = 1.0 - (-(4.2 + seed * 4.0) * dt).exp();
                vx[s] = (vx[s] + dx * follow).clamp(0.0, 1.0);
                vy[s] = (vy[s] + dy * follow + grav * dt * 0.45).clamp(0.0, 1.0);
                (vx[s], vy[s])
            }
            "arc" => {
                let dx = bx - ax;
                let dy = by - ay;
                let bend = (seed - 0.5) * 0.45 * env;
                ((goal_x - dy * bend).clamp(0.0, 1.0), (goal_y + dx * bend).clamp(0.0, 1.0))
            }
            "vortex" => {
                let dx = bx - ax;
                let dy = by - ay;
                let swirl = (if seed < 0.5 { 1.0 } else { -1.0 }) * 0.72 * env * (dx.hypot(dy) * 6.0).min(1.5);
                let mx = (ax + bx) * 0.5;
                let my = (ay + by) * 0.5;
                let rx = goal_x - mx;
                let ry = goal_y - my;
                ((mx + rx * swirl.cos() - ry * swirl.sin()).clamp(0.0, 1.0), (my + rx * swirl.sin() + ry * swirl.cos()).clamp(0.0, 1.0))
            }
            "glitch" => {
                let band = (ay * 18.0).floor();
                let bh = (band * 73.1 + (t_clock * 4.0).floor() * 19.7).sin() * 0.5 + 0.5;
                let lu = if bh > 0.62 { ease_cubic(((frac - 0.35) / 0.65).clamp(0.0, 1.0)) } else { u };
                let sx = if bh > 0.72 { (bh - 0.72) * 0.22 * env } else { 0.0 };
                ((ax + (bx - ax) * lu + sx).clamp(0.0, 1.0), ay + (by - ay) * lu)
            }
            _ => (goal_x, goal_y),
        };

        let so = s * 4;
        let (mut r, mut g, mut bl) = (conserved[so] as f32, conserved[so + 1] as f32, conserved[so + 2] as f32);

        if let Some(ef) = edges {
            if edge_inf > 0.001 {
                let m = ef.mag[s];
                let aenv = env.max(0.45);
                if edge_beh == "glow" {
                    let boost = m * 95.0 * edge_inf * aenv;
                    r = (r + boost).min(255.0);
                    g = (g + boost).min(255.0);
                    bl = (bl + boost).min(255.0);
                } else {
                    let amp = 0.04 * edge_inf * aenv * m;
                    x = (x + ef.tx[s] * amp).clamp(0.0, 1.0);
                    y = (y + ef.ty[s] * amp).clamp(0.0, 1.0);
                }
            }
        }

        let px = (x.clamp(0.0, 0.9999) * out_w as f32) as i32;
        let py = (y.clamp(0.0, 0.9999) * out_h as f32) as i32;
        let half = cell / 2;
        for dy in -half..=(cell - half - 1).max(0) {
            let yy = py + dy;
            if yy < 0 || yy >= out_h as i32 { continue; }
            for dx in -half..=(cell - half - 1).max(0) {
                let xx = px + dx;
                if xx < 0 || xx >= out_w as i32 { continue; }
                let o = ((yy as u32 * out_w + xx as u32) * 4) as usize;
                out[o] = r as u8;
                out[o + 1] = g as u8;
                out[o + 2] = bl as u8;
                out[o + 3] = 255;
            }
        }
    }

    out
}

// --- Image IO & Procedural Presets ---

fn load_image_info(path: &str) -> Result<(DynamicImage, u32, u32), String> {
    let img = image::open(path).map_err(|e| format!("Could not open image `{path}`: {e}"))?;
    let (w, h) = (img.width(), img.height());
    Ok((img, w, h))
}

fn sample_image_rgba(img: &DynamicImage, w: u32, h: u32, crop_mode: &str) -> Vec<u8> {
    let rgba_img = match crop_mode {
        "stretch" => img.resize_exact(w, h, FilterType::Triangle).to_rgba8(),
        "contain" => {
            let resized = img.resize(w, h, FilterType::Triangle).to_rgba8();
            let mut canvas = RgbaImage::from_pixel(w, h, Rgba([11, 13, 20, 255]));
            let ox = (w - resized.width()) / 2;
            let oy = (h - resized.height()) / 2;
            image::imageops::overlay(&mut canvas, &resized, ox as i64, oy as i64);
            canvas
        }
        _ => img.resize_to_fill(w, h, FilterType::Triangle).to_rgba8(),
    };
    rgba_img.into_raw()
}

fn save_rgba_png(path: &str, w: u32, h: u32, rgba: &[u8]) -> Result<(), String> {
    if let Some(parent) = Path::new(path).parent() {
        if !parent.as_os_str().is_empty() {
            let _ = fs::create_dir_all(parent);
        }
    }
    let img = RgbaImage::from_raw(w, h, rgba.to_vec())
        .ok_or_else(|| "Invalid RGBA buffer size".to_string())?;
    img.save(path).map_err(|e| format!("Failed saving PNG `{path}`: {e}"))
}

fn analyze_luma_and_edge(rgba: &[u8], w: u32, h: u32) -> (f32, f32) {
    let count = (w * h) as usize;
    let mut lsum = 0f32;
    for i in 0..count {
        let o = i * 4;
        lsum += (0.299 * rgba[o] as f32 + 0.587 * rgba[o + 1] as f32 + 0.114 * rgba[o + 2] as f32) / 255.0;
    }
    let edges = compute_sobel_field(w, h, rgba, None, None);
    (lsum / count.max(1) as f32, edges.mean_mag)
}

fn generate_procedural_preset(name: &str, size: u32) -> Vec<u8> {
    let mut rgba = vec![0u8; (size * size * 4) as usize];
    for y in 0..size {
        let ny = y as f32 / size as f32;
        for x in 0..size {
            let nx = x as f32 / size as f32;
            let (r, g, b) = match name {
                "vortex" => {
                    let rx = nx - 0.5;
                    let ry = ny - 0.5;
                    let rad = rx.hypot(ry);
                    let ang = ry.atan2(rx) + rad * 10.0;
                    let ring = ((rad * 14.0) as i32 + ((ang / std::f32::consts::PI) * 8.0) as i32) & 1;
                    if ring == 0 { (245, 240, 230) } else { (230, 57, 70) }
                }
                "bauhaus" => {
                    if nx < 0.38 && ny < 0.42 { (230, 57, 70) }
                    else if ny < 0.28 { (29, 53, 87) }
                    else if nx < 0.72 && ny < 0.70 { (244, 162, 97) }
                    else if ny < 0.70 { (42, 157, 143) }
                    else { (38, 70, 83) }
                }
                "synthwave" => {
                    let d = (nx - 0.5).hypot(ny - 0.38);
                    if d < 0.22 { (255, (230.0 * (1.0 - d * 3.0)).max(60.0) as u8, 120) }
                    else if ny > 0.62 { (15, 220, 210) }
                    else { (45, 12, 95) }
                }
                _ => {
                    // Sunset peaks
                    let d = (nx - 0.5).hypot(ny - 0.45);
                    if d < 0.16 { (255, 240, 175) }
                    else if ny > 0.68 - (nx * 9.0).sin().abs() * 0.14 { (32, 18, 52) }
                    else {
                        let r = (25.0 + ny * 225.0).min(255.0) as u8;
                        let g = (20.0 + ny * 145.0).min(255.0) as u8;
                        let b = (75.0 + (1.0 - ny) * 110.0).min(255.0) as u8;
                        (r, g, b)
                    }
                }
            };
            let o = ((y * size + x) * 4) as usize;
            rgba[o] = r; rgba[o + 1] = g; rgba[o + 2] = b; rgba[o + 3] = 255;
        }
    }
    rgba
}

// --- JSON Argument Helpers & MCP Schema Catalog ---

fn req_str<'a>(v: &'a Value, key: &str) -> Result<&'a str, String> {
    v.get(key)
        .and_then(|x| x.as_str())
        .ok_or_else(|| format!("Missing required string parameter `{key}`"))
}

fn opt_str<'a>(v: &'a Value, key: &str, def: &'a str) -> &'a str {
    v.get(key).and_then(|x| x.as_str()).unwrap_or(def)
}

fn opt_u32(v: &Value, key: &str, def: u32) -> u32 {
    v.get(key).and_then(|x| x.as_u64()).map(|n| n as u32).unwrap_or(def)
}

fn opt_f32(v: &Value, key: &str, def: f32) -> f32 {
    v.get(key).and_then(|x| x.as_f64()).map(|n| n as f32).unwrap_or(def)
}

fn opt_bool(v: &Value, key: &str, def: bool) -> bool {
    v.get(key).and_then(|x| x.as_bool()).unwrap_or(def)
}

fn styles_catalog_json() -> Value {
    json!({
        "animation_styles": [
            { "id": "direct", "description": "Smooth cubic-eased direct trajectories" },
            { "id": "vortex", "description": "Curved Bezier arcs with galaxy vortex swirl" },
            { "id": "wave", "description": "Staggered diagonal/radial ripple wave sweep" },
            { "id": "gravity", "description": "Pixels crumble downward under gravity then rise into target" },
            { "id": "blackhole", "description": "Relativistic accretion-ring swirl around central singularity" },
            { "id": "evolution", "description": "Replays recorded solver pairwise swap snapshots step-by-step" }
        ],
        "edge_behaviors": [
            { "id": "contour", "description": "Steers particles along 3x3 Sobel contour tangents" },
            { "id": "stagger", "description": "Edge contours race ahead to sketch target silhouette first" },
            { "id": "glow", "description": "Illuminates detected edge particles mid-morph" }
        ],
        "subtlety_presets": {
            "full_morph": { "proximity_weight": 0.18, "move_threshold": 0.0 },
            "balanced": { "proximity_weight": 0.58, "move_threshold": 0.18 },
            "subtle": { "proximity_weight": 0.74, "move_threshold": 0.32 },
            "whisper": { "proximity_weight": 0.82, "move_threshold": 0.44 }
        }
    })
}

fn resource_list() -> Value {
    json!([
        {
            "uri": "imagemorph://engine/status",
            "name": "Engine & Hardware Status",
            "description": "Live Apple Metal GPU adapter, CPU core count, and supported capabilities",
            "mimeType": "application/json"
        },
        {
            "uri": "imagemorph://catalog/styles",
            "name": "Animation Styles & Presets Catalog",
            "description": "All supported morph animation styles, Sobel edge behaviors, and subtlety presets",
            "mimeType": "application/json"
        },
        {
            "uri": "imagemorph://docs/usage",
            "name": "ImageMorph MCP Usage Guide",
            "description": "Workflow recipes for Obamify boomerang GIFs, subtle morphs, and edge-guided renders",
            "mimeType": "text/markdown"
        }
    ])
}

fn prompt_list() -> Value {
    json!([
        {
            "name": "create_obamify_boomerang",
            "description": "Generate an Obamify-style bijective pixel-rearrangement boomerang GIF",
            "arguments": [
                { "name": "source_path", "required": true },
                { "name": "target_path", "required": true },
                { "name": "output_path", "required": true }
            ]
        },
        {
            "name": "create_subtle_morph",
            "description": "Generate a subtle high-proximity morph keeping most source pixels anchored",
            "arguments": [
                { "name": "source_path", "required": true },
                { "name": "target_path", "required": true },
                { "name": "output_path", "required": true }
            ]
        },
        {
            "name": "create_edge_guided_morph",
            "description": "Generate a Sobel contour-guided particle morph animation",
            "arguments": [
                { "name": "source_path", "required": true },
                { "name": "target_path", "required": true },
                { "name": "output_path", "required": true }
            ]
        }
    ])
}

fn tool_schemas() -> Value {
    json!([
        {
            "name": "get_engine_info",
            "description": "Inspect the native Rust + Apple Metal (wgpu) GPU adapter, CPU cores, and supported limits.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "list_animation_styles",
            "description": "List all available morph animation styles, Sobel edge behaviors, and subtlety presets.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "analyze_images",
            "description": "Inspect source and target image dimensions, luminance overlap, and Sobel edge density.",
            "inputSchema": {
                "type": "object",
                "required": ["source_path", "target_path"],
                "properties": {
                    "source_path": { "type": "string" },
                    "target_path": { "type": "string" },
                    "resolution": { "type": "integer", "default": 128 },
                    "crop_mode": { "type": "string", "enum": ["cover", "contain", "stretch"], "default": "cover" }
                }
            }
        },
        {
            "name": "morph_images_to_gif",
            "description": "Solve a bijective 1-to-1 pixel rearrangement on Apple Metal / Rayon and export a looping or boomerang GIF.",
            "inputSchema": {
                "type": "object",
                "required": ["source_path", "target_path", "output_path"],
                "properties": {
                    "source_path": { "type": "string" },
                    "target_path": { "type": "string" },
                    "output_path": { "type": "string" },
                    "resolution": { "type": "integer", "default": 128 },
                    "output_size": { "type": "integer", "default": 384 },
                    "algorithm": { "type": "string", "enum": ["genetic", "sort"], "default": "genetic" },
                    "quality": { "type": "string", "enum": ["fast", "balanced", "high"], "default": "balanced" },
                    "crop_mode": { "type": "string", "enum": ["cover", "contain", "stretch"], "default": "cover" },
                    "style": { "type": "string", "enum": ["direct", "vortex", "wave", "gravity", "blackhole", "evolution"], "default": "vortex" },
                    "proximity_weight": { "type": "number", "default": 0.18 },
                    "move_threshold": { "type": "number", "default": 0.0 },
                    "edge_influence": { "type": "number", "default": 0.0 },
                    "edge_behavior": { "type": "string", "enum": ["contour", "stagger", "glow"], "default": "contour" },
                    "fps": { "type": "integer", "default": 18 },
                    "duration_sec": { "type": "number", "default": 2.2 },
                    "hold_sec": { "type": "number", "default": 0.6 },
                    "boomerang": { "type": "boolean", "default": true }
                }
            }
        },
        {
            "name": "morph_images_to_video",
            "description": "Generate an MP4 (H.264) or WebM (VP9) video morphing from a start image to an end image using Apple Metal / Rayon bijective pixel rearrangement.",
            "inputSchema": {
                "type": "object",
                "required": ["source_path", "target_path", "output_path"],
                "properties": {
                    "source_path": { "type": "string" },
                    "target_path": { "type": "string" },
                    "output_path": { "type": "string", "description": "Output path ending in .mp4 or .webm" },
                    "resolution": { "type": "integer", "default": 128 },
                    "output_size": { "type": "integer", "default": 512 },
                    "algorithm": { "type": "string", "enum": ["genetic", "sort"], "default": "genetic" },
                    "quality": { "type": "string", "enum": ["fast", "balanced", "high"], "default": "balanced" },
                    "crop_mode": { "type": "string", "enum": ["cover", "contain", "stretch"], "default": "cover" },
                    "style": { "type": "string", "enum": ["direct", "vortex", "wave", "gravity", "blackhole", "evolution"], "default": "vortex" },
                    "proximity_weight": { "type": "number", "default": 0.18 },
                    "move_threshold": { "type": "number", "default": 0.0 },
                    "edge_influence": { "type": "number", "default": 0.0 },
                    "edge_behavior": { "type": "string", "enum": ["contour", "stagger", "glow"], "default": "contour" },
                    "fps": { "type": "integer", "default": 30 },
                    "duration_sec": { "type": "number", "default": 3.0 },
                    "hold_sec": { "type": "number", "default": 0.6 },
                    "boomerang": { "type": "boolean", "default": false }
                }
            }
        },
        {
            "name": "transform_video",
            "description": "Transform an entire input video (MP4/MOV/WebM) so every frame is reconstructed strictly by shifting Frame 1's (or an optional custom palette image's) exact pixels, preserving native aspect ratio and original audio.",
            "inputSchema": {
                "type": "object",
                "required": ["input_video_path", "output_path"],
                "properties": {
                    "input_video_path": { "type": "string" },
                    "output_path": { "type": "string", "description": "Output path ending in .mp4 or .webm" },
                    "palette_image_path": { "type": "string", "description": "Optional image supplying the color palette instead of Video Frame 1" },
                    "include_palette_intro": { "type": "boolean", "default": false },
                    "max_resolution": { "type": "integer", "default": 160 },
                    "output_max_size": { "type": "integer", "default": 512 },
                    "keyframe_fps": { "type": "integer", "default": 8 },
                    "output_fps": { "type": "integer", "default": 30 },
                    "start_sec": { "type": "number", "default": 0.0 },
                    "duration_sec": { "type": "number", "description": "Omit to transform the full length of the video" },
                    "proximity_weight": { "type": "number", "default": 0.28 },
                    "quality": { "type": "string", "enum": ["fast", "balanced", "high"], "default": "balanced" },
                    "interp_style": { "type": "string", "enum": ["smooth", "liquid", "syrup", "drip", "jelly", "vortex", "arc", "glitch", "linear"], "default": "smooth" },
                    "edge_influence": { "type": "number", "default": 0.0 },
                    "edge_behavior": { "type": "string", "enum": ["contour", "stagger", "glow"], "default": "contour" },
                    "keep_audio": { "type": "boolean", "default": true }
                }
            }
        },
        {
            "name": "render_morph_frame",
            "description": "Render a single high-resolution PNG frame at progress `t` in [0.0, 1.0] of a bijective pixel morph.",
            "inputSchema": {
                "type": "object",
                "required": ["source_path", "target_path", "output_path"],
                "properties": {
                    "source_path": { "type": "string" },
                    "target_path": { "type": "string" },
                    "output_path": { "type": "string" },
                    "progress": { "type": "number", "default": 0.5 },
                    "resolution": { "type": "integer", "default": 128 },
                    "output_size": { "type": "integer", "default": 512 },
                    "algorithm": { "type": "string", "enum": ["genetic", "sort"], "default": "genetic" },
                    "quality": { "type": "string", "enum": ["fast", "balanced", "high"], "default": "balanced" },
                    "style": { "type": "string", "default": "direct" },
                    "proximity_weight": { "type": "number", "default": 0.18 },
                    "move_threshold": { "type": "number", "default": 0.0 },
                    "edge_influence": { "type": "number", "default": 0.0 },
                    "edge_behavior": { "type": "string", "enum": ["contour", "stagger", "glow"], "default": "contour" }
                }
            }
        },
        {
            "name": "morph_sequence_to_gif",
            "description": "Chain 2+ images into a multi-stage looping GIF conserving Image 1's exact pixels across every stage.",
            "inputSchema": {
                "type": "object",
                "required": ["image_paths", "output_path"],
                "properties": {
                    "image_paths": { "type": "array", "items": { "type": "string" }, "minItems": 2 },
                    "output_path": { "type": "string" },
                    "resolution": { "type": "integer", "default": 128 },
                    "output_size": { "type": "integer", "default": 384 },
                    "quality": { "type": "string", "enum": ["fast", "balanced", "high"], "default": "balanced" },
                    "proximity_weight": { "type": "number", "default": 0.25 },
                    "steps_per_transition": { "type": "integer", "default": 14 },
                    "fps": { "type": "integer", "default": 16 }
                }
            }
        },
        {
            "name": "compute_edge_map",
            "description": "Generate a 3x3 Sobel edge-detection visualization PNG from any input image.",
            "inputSchema": {
                "type": "object",
                "required": ["image_path", "output_path"],
                "properties": {
                    "image_path": { "type": "string" },
                    "output_path": { "type": "string" },
                    "resolution": { "type": "integer", "default": 256 },
                    "gain": { "type": "number", "default": 1.5 }
                }
            }
        },
        {
            "name": "generate_preset_image",
            "description": "Generate a procedural artwork PNG (`sunset`, `vortex`, `bauhaus`, `synthwave`) to disk.",
            "inputSchema": {
                "type": "object",
                "required": ["output_path"],
                "properties": {
                    "preset": { "type": "string", "enum": ["sunset", "vortex", "bauhaus", "synthwave"], "default": "sunset" },
                    "output_path": { "type": "string" },
                    "size": { "type": "integer", "default": 512 }
                }
            }
        },
        {
            "name": "benchmark_solver",
            "description": "Benchmark Apple Metal GPU vs. Rust CPU solver performance at a given grid resolution.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "resolution": { "type": "integer", "default": 256 },
                    "quality": { "type": "string", "enum": ["fast", "balanced", "high"], "default": "balanced" }
                }
            }
        },
        {
            "name": "compute_pixel_mapping",
            "description": "Solve Source -> Target and export the raw bijective permutation & error metrics to a JSON file.",
            "inputSchema": {
                "type": "object",
                "required": ["source_path", "target_path", "output_path"],
                "properties": {
                    "source_path": { "type": "string" },
                    "target_path": { "type": "string" },
                    "output_path": { "type": "string" },
                    "resolution": { "type": "integer", "default": 128 },
                    "algorithm": { "type": "string", "enum": ["genetic", "sort"], "default": "genetic" },
                    "quality": { "type": "string", "enum": ["fast", "balanced", "high"], "default": "balanced" },
                    "proximity_weight": { "type": "number", "default": 0.18 },
                    "move_threshold": { "type": "number", "default": 0.0 }
                }
            }
        }
    ])
}
