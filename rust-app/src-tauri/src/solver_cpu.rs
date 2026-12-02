//! Multi-core Rayon CPU fallback & Luminance Sort solver.

use crate::solver_gpu::{compute_stats, ImageSolveOutput, VideoSolveOutput};
use rayon::prelude::*;
use std::time::Instant;

#[inline(always)]
fn color_dist_sq(r1: u8, g1: u8, b1: u8, r2: u8, g2: u8, b2: u8) -> f32 {
    let dr = r1 as f32 - r2 as f32;
    let dg = g1 as f32 - g2 as f32;
    let db = b1 as f32 - b2 as f32;
    let rm = (r1 as f32 + r2 as f32) * 0.5;
    (2.0 + rm * 0.00390625) * dr * dr
        + 4.0 * dg * dg
        + (2.0 + (255.0 - rm) * 0.00390625) * db * db
}

fn invert_perm(perm: &[u32]) -> Vec<u32> {
    let mut inv = vec![0u32; perm.len()];
    for (t, &s) in perm.iter().enumerate() {
        inv[s as usize] = t as u32;
    }
    inv
}

pub fn solve_image_sort(
    width: u32,
    height: u32,
    src_rgba: &[u8],
    dst_rgba: &[u8],
    proximity_weight: f32,
) -> ImageSolveOutput {
    let t0 = Instant::now();
    let count = (width as usize) * (height as usize);
    let spatial_mix = proximity_weight.powf(1.5) * 900.0;
    let inv_w = 1.0 / width as f32;
    let inv_h = 1.0 / height as f32;

    let mut src_idx: Vec<(f32, u32)> = (0..count)
        .into_par_iter()
        .map(|i| {
            let o = i * 4;
            let x = (i as u32 % width) as f32 * inv_w;
            let y = (i as u32 / width) as f32 * inv_h;
            let lum = 0.299 * src_rgba[o] as f32
                + 0.587 * src_rgba[o + 1] as f32
                + 0.114 * src_rgba[o + 2] as f32;
            let chroma = (src_rgba[o] as f32 - src_rgba[o + 2] as f32) * 0.14;
            (lum * 10.0 + chroma + (x + y * 1.37) * spatial_mix, i as u32)
        })
        .collect();

    let mut dst_idx: Vec<(f32, u32)> = (0..count)
        .into_par_iter()
        .map(|i| {
            let o = i * 4;
            let x = (i as u32 % width) as f32 * inv_w;
            let y = (i as u32 / width) as f32 * inv_h;
            let lum = 0.299 * dst_rgba[o] as f32
                + 0.587 * dst_rgba[o + 1] as f32
                + 0.114 * dst_rgba[o + 2] as f32;
            let chroma = (dst_rgba[o] as f32 - dst_rgba[o + 2] as f32) * 0.14;
            (lum * 10.0 + chroma + (x + y * 1.37) * spatial_mix, i as u32)
        })
        .collect();

    src_idx.par_sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
    dst_idx.par_sort_unstable_by(|a, b| a.0.total_cmp(&b.0));

    let mut source_to_target = vec![0u32; count];
    for k in 0..count {
        source_to_target[src_idx[k].1 as usize] = dst_idx[k].1;
    }

    let (avg_color_error, moved_count) = compute_stats(&source_to_target, src_rgba, dst_rgba, count);
    let init: Vec<u32> = (0..count as u32).collect();

    ImageSolveOutput {
        snapshots: vec![init, source_to_target.clone()],
        source_to_target,
        avg_color_error,
        moved_count,
        elapsed_ms: t0.elapsed().as_millis() as u64,
        engine: "Rust Rayon Sort".to_string(),
    }
}

pub fn solve_image_cpu(
    width: u32,
    height: u32,
    src_rgba: &[u8],
    dst_rgba: &[u8],
    proximity_weight: f32,
    move_threshold: f32,
    quality: &str,
) -> ImageSolveOutput {
    let t0 = Instant::now();
    let count = (width as usize) * (height as usize);
    let max_dim = width.max(height);
    let mut perm: Vec<u32> = (0..count as u32).collect();
    let mut snapshots = vec![perm.clone()];

    let prox_k = if proximity_weight <= 0.001 {
        0.0
    } else {
        (proximity_weight.powf(3.0) * 850_000.0) / (2.0 * count as f32)
    };
    let home_bonus = proximity_weight.powf(2.5) * 1400.0 + move_threshold.powf(2.0) * 1600.0;

    let passes = match quality {
        "fast" => 36,
        "high" => 110,
        _ => 64,
    };
    let mut rng: u32 = 42_069 + width * 17 + height;
    let mut next_u32 = || -> u32 {
        rng ^= rng << 13;
        rng ^= rng >> 17;
        rng ^= rng << 5;
        rng
    };

    for pass in 0..passes {
        let p = pass as f32 / passes as f32;
        let max_rad = ((max_dim as f32) * (1.0 - p * 0.9).powf(1.7)).max(2.0) as i32;
        for _ in 0..count {
            let a = (next_u32() as usize) % count;
            let b = if (next_u32() & 7) == 0 {
                (next_u32() as usize) % count
            } else {
                let ax = (a as u32 % width) as i32;
                let ay = (a as u32 / width) as i32;
                let ox = ((next_u32() % (max_rad as u32 * 2 + 1)) as i32) - max_rad;
                let oy = ((next_u32() % (max_rad as u32 * 2 + 1)) as i32) - max_rad;
                let bx = (ax + ox).clamp(0, width as i32 - 1) as usize;
                let by = (ay + oy).clamp(0, height as i32 - 1) as usize;
                by * (width as usize) + bx
            };
            if a == b {
                continue;
            }
            let sa = perm[a] as usize;
            let sb = perm[b] as usize;
            let (sao, sbo, ao, bo) = (sa * 4, sb * 4, a * 4, b * 4);
            let mut cur = color_dist_sq(
                src_rgba[sao], src_rgba[sao + 1], src_rgba[sao + 2],
                dst_rgba[ao], dst_rgba[ao + 1], dst_rgba[ao + 2],
            ) + color_dist_sq(
                src_rgba[sbo], src_rgba[sbo + 1], src_rgba[sbo + 2],
                dst_rgba[bo], dst_rgba[bo + 1], dst_rgba[bo + 2],
            );
            let mut swp = color_dist_sq(
                src_rgba[sbo], src_rgba[sbo + 1], src_rgba[sbo + 2],
                dst_rgba[ao], dst_rgba[ao + 1], dst_rgba[ao + 2],
            ) + color_dist_sq(
                src_rgba[sao], src_rgba[sao + 1], src_rgba[sao + 2],
                dst_rgba[bo], dst_rgba[bo + 1], dst_rgba[bo + 2],
            );
            if prox_k > 0.0 {
                let (ax, ay) = ((a as u32 % width) as f32, (a as u32 / width) as f32);
                let (bx, by) = ((b as u32 % width) as f32, (b as u32 / width) as f32);
                let (sax, say) = ((sa as u32 % width) as f32, (sa as u32 / width) as f32);
                let (sbx, sby) = ((sb as u32 % width) as f32, (sb as u32 / width) as f32);
                cur += prox_k * ((sax - ax).powi(2) + (say - ay).powi(2) + (sbx - bx).powi(2) + (sby - by).powi(2));
                swp += prox_k * ((sbx - ax).powi(2) + (sby - ay).powi(2) + (sax - bx).powi(2) + (say - by).powi(2));
            }
            if home_bonus > 0.0 {
                if sa == a { cur -= home_bonus; }
                if sb == b { cur -= home_bonus; }
                if sb == a { swp -= home_bonus; }
                if sa == b { swp -= home_bonus; }
            }
            if swp < cur {
                perm.swap(a, b);
            }
        }
        if pass % 8 == 0 {
            snapshots.push(invert_perm(&perm));
        }
    }

    let source_to_target = invert_perm(&perm);
    snapshots.push(source_to_target.clone());
    let (avg_color_error, moved_count) = compute_stats(&source_to_target, src_rgba, dst_rgba, count);

    ImageSolveOutput {
        source_to_target,
        snapshots,
        avg_color_error,
        moved_count,
        elapsed_ms: t0.elapsed().as_millis() as u64,
        engine: "Rust CPU".to_string(),
    }
}

pub fn solve_video_cpu(
    width: u32,
    height: u32,
    frames_rgba: &[Vec<u8>],
    palette_rgba: Option<&[u8]>,
    include_palette_intro: bool,
    proximity_weight: f32,
    quality: &str,
) -> VideoSolveOutput {
    let t0 = Instant::now();
    let count = (width as usize) * (height as usize);
    let has_custom = palette_rgba.is_some();
    let conserved = palette_rgba.unwrap_or(&frames_rgba[0]);
    let mut perm: Vec<u32> = (0..count as u32).collect();
    let mut perms = Vec::new();
    if !has_custom || include_palette_intro {
        perms.push(perm.clone());
    }

    let passes = match quality {
        "fast" => 8,
        "high" => 24,
        _ => 14,
    };
    let prox_k = if proximity_weight <= 0.001 {
        0.0
    } else {
        (proximity_weight.powf(2.4) * 900_000.0) / (2.0 * count as f32)
    };
    let mut rng: u32 = 99_123 + width;
    let mut next_u32 = || -> u32 {
        rng ^= rng << 13;
        rng ^= rng >> 17;
        rng ^= rng << 5;
        rng
    };

    let mut err_sum = 0.0;
    let mut err_count = 0usize;
    let start_idx = if has_custom { 0 } else { 1 };
    let mut prev_pos = vec![(0f32, 0f32); count];

    for f in start_idx..frames_rgba.len() {
        let dst = &frames_rgba[f];
        for (t, &s) in perm.iter().enumerate() {
            prev_pos[s as usize] = ((t as u32 % width) as f32, (t as u32 / width) as f32);
        }
        let max_dim = width.max(height) as i32;
        for pass in 0..passes {
            let p = pass as f32 / passes as f32;
            let rad = ((max_dim as f32) * 0.45 * (1.0 - p * 0.85)).max(2.0) as i32;
            for _ in 0..count {
                let a = (next_u32() as usize) % count;
                let ax = (a as u32 % width) as i32;
                let ay = (a as u32 / width) as i32;
                let ox = ((next_u32() % (rad as u32 * 2 + 1)) as i32) - rad;
                let oy = ((next_u32() % (rad as u32 * 2 + 1)) as i32) - rad;
                let bx = (ax + ox).clamp(0, width as i32 - 1) as usize;
                let by = (ay + oy).clamp(0, height as i32 - 1) as usize;
                let b = by * (width as usize) + bx;
                if a == b { continue; }
                let sa = perm[a] as usize;
                let sb = perm[b] as usize;
                let (sao, sbo, ao, bo) = (sa * 4, sb * 4, a * 4, b * 4);
                let mut cur = color_dist_sq(
                    conserved[sao], conserved[sao + 1], conserved[sao + 2],
                    dst[ao], dst[ao + 1], dst[ao + 2],
                ) + color_dist_sq(
                    conserved[sbo], conserved[sbo + 1], conserved[sbo + 2],
                    dst[bo], dst[bo + 1], dst[bo + 2],
                );
                let mut swp = color_dist_sq(
                    conserved[sbo], conserved[sbo + 1], conserved[sbo + 2],
                    dst[ao], dst[ao + 1], dst[ao + 2],
                ) + color_dist_sq(
                    conserved[sao], conserved[sao + 1], conserved[sao + 2],
                    dst[bo], dst[bo + 1], dst[bo + 2],
                );
                if prox_k > 0.0 {
                    let (pax, pay) = prev_pos[sa];
                    let (pbx, pby) = prev_pos[sb];
                    cur += prox_k * ((pax - ax as f32).powi(2) + (pay - ay as f32).powi(2) + (pbx - bx as f32).powi(2) + (pby - by as f32).powi(2));
                    swp += prox_k * ((pbx - ax as f32).powi(2) + (pby - ay as f32).powi(2) + (pax - bx as f32).powi(2) + (pay - by as f32).powi(2));
                }
                if swp < cur {
                    perm.swap(a, b);
                }
            }
        }
        let s2t = invert_perm(&perm);
        let (e, _) = compute_stats(&s2t, conserved, dst, count);
        err_sum += e;
        err_count += 1;
        perms.push(s2t);
    }

    VideoSolveOutput {
        perms,
        avg_color_error: if err_count > 0 { err_sum / err_count as f64 } else { 0.0 },
        elapsed_ms: t0.elapsed().as_millis() as u64,
        engine: "Rust CPU".to_string(),
    }
}
