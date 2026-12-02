mod gif_export;
pub mod mcp_server;
mod solver_cpu;
mod solver_gpu;

use serde::Serialize;
use solver_gpu::GpuSolverEngine;
use std::sync::Mutex;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::State;

struct AppState {
    gpu: Mutex<Option<GpuSolverEngine>>,
}

#[derive(Serialize)]
struct BackendInfo {
    engine: String,
    has_metal_gpu: bool,
    cpu_cores: usize,
}

#[inline]
fn read_u32(b: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([b[off], b[off + 1], b[off + 2], b[off + 3]])
}

#[inline]
fn read_f32(b: &[u8], off: usize) -> f32 {
    f32::from_le_bytes([b[off], b[off + 1], b[off + 2], b[off + 3]])
}

#[inline]
fn quality_str(id: u32) -> &'static str {
    match id {
        0 => "fast",
        2 => "high",
        _ => "balanced",
    }
}

#[tauri::command]
fn get_backend_info(state: State<'_, AppState>) -> BackendInfo {
    let guard = state.gpu.lock().unwrap();
    let cores = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    match guard.as_ref() {
        Some(gpu) => BackendInfo {
            engine: format!("⚡ Hybrid Metal ({}) + Rust CPU", gpu.adapter_name),
            has_metal_gpu: true,
            cpu_cores: cores,
        },
        None => BackendInfo {
            engine: format!("Rust Rayon ({cores} cores)"),
            has_metal_gpu: false,
            cpu_cores: cores,
        },
    }
}

/// Zero-copy binary IPC image solver with auto-hybrid CPU (<= 96x96) / Apple Metal (>= 128x128) dispatch.
#[tauri::command]
fn solve_image_binary(
    request: Request<'_>,
    state: State<'_, AppState>,
) -> Result<Response, String> {
    let bytes = match request.body() {
        InvokeBody::Raw(b) => b.as_slice(),
        _ => return Err("Expected raw binary payload".into()),
    };
    if bytes.len() < 24 {
        return Err("Payload too short".into());
    }

    let width = read_u32(bytes, 0);
    let height = read_u32(bytes, 4);
    let algo_id = read_u32(bytes, 8);
    let quality_id = read_u32(bytes, 12);
    let proximity_weight = read_f32(bytes, 16);
    let move_threshold = read_f32(bytes, 20);
    let quality = quality_str(quality_id);

    let count = (width as usize) * (height as usize);
    let img_bytes = count * 4;
    if bytes.len() < 24 + img_bytes * 2 {
        return Err("Truncated RGBA image buffers".into());
    }

    let src = &bytes[24..24 + img_bytes];
    let dst = &bytes[24 + img_bytes..24 + img_bytes * 2];

    // Auto-hybrid dispatch:
    //  - Sort -> Rayon parallel CPU
    //  - Small grids (<= 96x96) -> L2-cached Rust CPU (skips GPU submit/readback latency)
    //  - Large grids (> 96x96) -> Native Apple Metal (wgpu)
    let out = if algo_id == 1 {
        solver_cpu::solve_image_sort(width, height, src, dst, proximity_weight)
    } else if count <= 96 * 96 {
        solver_cpu::solve_image_cpu(width, height, src, dst, proximity_weight, move_threshold, quality)
    } else {
        let guard = state.gpu.lock().unwrap();
        if let Some(gpu) = guard.as_ref() {
            gpu.solve_image(width, height, src, dst, proximity_weight, move_threshold, quality)
        } else {
            solver_cpu::solve_image_cpu(width, height, src, dst, proximity_weight, move_threshold, quality)
        }
    };

    let engine_bytes = out.engine.as_bytes();
    let engine_padded = (engine_bytes.len() + 3) & !3;
    let total_len = 32
        + engine_padded
        + out.source_to_target.len() * 4
        + out.snapshots.len() * count * 4;

    let mut resp = Vec::with_capacity(total_len);
    resp.extend_from_slice(&(count as u32).to_le_bytes());
    resp.extend_from_slice(&(out.snapshots.len() as u32).to_le_bytes());
    resp.extend_from_slice(&(out.moved_count as u32).to_le_bytes());
    resp.extend_from_slice(&(out.elapsed_ms as u32).to_le_bytes());
    resp.extend_from_slice(&out.avg_color_error.to_le_bytes());
    resp.extend_from_slice(&(engine_bytes.len() as u32).to_le_bytes());
    resp.extend_from_slice(&0u32.to_le_bytes());

    resp.extend_from_slice(engine_bytes);
    resp.resize(32 + engine_padded, 0);

    resp.extend_from_slice(bytemuck::cast_slice(&out.source_to_target));
    for snap in &out.snapshots {
        resp.extend_from_slice(bytemuck::cast_slice(snap));
    }

    Ok(Response::new(resp))
}

/// Zero-copy binary IPC chained video solver with auto-hybrid CPU / Apple Metal dispatch.
#[tauri::command]
fn solve_video_binary(
    request: Request<'_>,
    state: State<'_, AppState>,
) -> Result<Response, String> {
    let bytes = match request.body() {
        InvokeBody::Raw(b) => b.as_slice(),
        _ => return Err("Expected raw binary payload".into()),
    };
    if bytes.len() < 28 {
        return Err("Payload too short".into());
    }

    let width = read_u32(bytes, 0);
    let height = read_u32(bytes, 4);
    let num_frames = read_u32(bytes, 8) as usize;
    let flags = read_u32(bytes, 12);
    let quality_id = read_u32(bytes, 16);
    let proximity_weight = read_f32(bytes, 20);
    let quality = quality_str(quality_id);

    let has_palette = (flags & 1) != 0;
    let include_palette_intro = (flags & 2) != 0;

    let count = (width as usize) * (height as usize);
    let frame_bytes = count * 4;
    let mut offset = 28usize;

    let palette_slice = if has_palette {
        if bytes.len() < offset + frame_bytes {
            return Err("Truncated palette buffer".into());
        }
        let s = &bytes[offset..offset + frame_bytes];
        offset += frame_bytes;
        Some(s)
    } else {
        None
    };

    if bytes.len() < offset + num_frames * frame_bytes {
        return Err("Truncated video frame buffers".into());
    }

    let mut frames = Vec::with_capacity(num_frames);
    for f in 0..num_frames {
        let start = offset + f * frame_bytes;
        frames.push(bytes[start..start + frame_bytes].to_vec());
    }

    // Auto-hybrid dispatch: tiny grids <= 96x96 -> Rust CPU; larger -> Native Apple Metal (wgpu)
    let out = if count <= 96 * 96 {
        solver_cpu::solve_video_cpu(
            width,
            height,
            &frames,
            palette_slice,
            include_palette_intro,
            proximity_weight,
            quality,
        )
    } else {
        let guard = state.gpu.lock().unwrap();
        if let Some(gpu) = guard.as_ref() {
            gpu.solve_video(
                width,
                height,
                &frames,
                palette_slice,
                include_palette_intro,
                proximity_weight,
                quality,
            )
        } else {
            solver_cpu::solve_video_cpu(
                width,
                height,
                &frames,
                palette_slice,
                include_palette_intro,
                proximity_weight,
                quality,
            )
        }
    };

    let engine_bytes = out.engine.as_bytes();
    let engine_padded = (engine_bytes.len() + 3) & !3;
    let total_len = 32 + engine_padded + out.perms.len() * count * 4;

    let mut resp = Vec::with_capacity(total_len);
    resp.extend_from_slice(&(count as u32).to_le_bytes());
    resp.extend_from_slice(&(out.perms.len() as u32).to_le_bytes());
    resp.extend_from_slice(&(out.elapsed_ms as u32).to_le_bytes());
    resp.extend_from_slice(&(engine_bytes.len() as u32).to_le_bytes());
    resp.extend_from_slice(&out.avg_color_error.to_le_bytes());
    resp.extend_from_slice(&0u64.to_le_bytes());

    resp.extend_from_slice(engine_bytes);
    resp.resize(32 + engine_padded, 0);

    for perm in &out.perms {
        resp.extend_from_slice(bytemuck::cast_slice(perm));
    }

    Ok(Response::new(resp))
}

/// Zero-copy binary IPC native GIF89a encoder.
#[tauri::command]
fn encode_gif_binary(request: Request<'_>) -> Result<Response, String> {
    let bytes = match request.body() {
        InvokeBody::Raw(b) => b.as_slice(),
        _ => return Err("Expected raw binary payload".into()),
    };
    if bytes.len() < 16 {
        return Err("GIF payload too short".into());
    }

    let width = read_u32(bytes, 0) as u16;
    let height = read_u32(bytes, 4) as u16;
    let num_frames = read_u32(bytes, 8) as usize;
    let order_len = read_u32(bytes, 12) as usize;

    let mut off = 16usize;
    let mut frame_order = Vec::with_capacity(order_len);
    for _ in 0..order_len {
        frame_order.push(read_u32(bytes, off) as usize);
        off += 4;
    }

    let mut delays_cs = Vec::with_capacity(order_len);
    for _ in 0..order_len {
        delays_cs.push(u16::from_le_bytes([bytes[off], bytes[off + 1]]));
        off += 2;
    }
    off = (off + 3) & !3;

    let frame_bytes = (width as usize) * (height as usize) * 4;
    let mut frames = Vec::with_capacity(num_frames);
    for _ in 0..num_frames {
        frames.push(bytes[off..off + frame_bytes].to_vec());
        off += frame_bytes;
    }

    let gif_bytes = gif_export::encode_looping_gif(width, height, frames, &frame_order, &delays_cs)?;
    Ok(Response::new(gif_bytes))
}

pub fn run_mcp_stdio() {
    let server = mcp_server::McpServer::new();
    server.run_stdio();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let gpu = GpuSolverEngine::try_new();
    tauri::Builder::default()
        .manage(AppState {
            gpu: Mutex::new(gpu),
        })
        .invoke_handler(tauri::generate_handler![
            get_backend_info,
            solve_image_binary,
            solve_video_binary,
            encode_gif_binary,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ImageMorph Studio");
}
