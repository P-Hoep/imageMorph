//! Native Apple Metal (`wgpu`) Compute Shader Pixel-Assignment Engine.
//!
//! Executes race-free parallel disjoint strided pairwise swaps (H, V, Diag, Anti-Diag)
//! directly on the macOS GPU using dynamic uniform offsets and GPU-side permutation inversion.

use bytemuck::{Pod, Zeroable};
use std::num::NonZeroU64;
use std::time::Instant;
use wgpu::util::DeviceExt;

const SWAP_WGSL: &str = r#"
struct Params {
  width: u32,
  height: u32,
  dx: i32,
  dy: i32,
  ox: u32,
  oy: u32,
  axis_mode: u32,
  stride: u32,
  prox_k: f32,
  home_bonus: f32,
  _pad0: f32,
  _pad1: f32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> src_colors: array<u32>;
@group(0) @binding(2) var<storage, read> dst_colors: array<u32>;
@group(0) @binding(3) var<storage, read> locked_mask: array<u32>;
@group(0) @binding(4) var<storage, read> prev_pos: array<u32>;
@group(0) @binding(5) var<storage, read_write> perm: array<u32>;

fn color_dist_sq(c1: u32, c2: u32) -> f32 {
  let r1 = f32(c1 & 255u);
  let g1 = f32((c1 >> 8u) & 255u);
  let b1 = f32((c1 >> 16u) & 255u);

  let r2 = f32(c2 & 255u);
  let g2 = f32((c2 >> 8u) & 255u);
  let b2 = f32((c2 >> 16u) & 255u);

  let dr = r1 - r2;
  let dg = g1 - g2;
  let db = b1 - b2;
  let rm = (r1 + r2) * 0.5;
  return (2.0 + rm * 0.00390625) * dr * dr +
         4.0 * dg * dg +
         (2.0 + (255.0 - rm) * 0.00390625) * db * db;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let w = params.width;
  let h = params.height;
  let x = gid.x;
  let y = gid.y;
  if (x >= w || y >= h) {
    return;
  }

  let s = params.stride;
  if (params.axis_mode == 0u) {
    if ((((x + params.ox) / s) & 1u) != 0u) { return; }
  } else {
    if ((((y + params.oy) / s) & 1u) != 0u) { return; }
  }

  let bx_i = i32(x) + params.dx;
  let by_i = i32(y) + params.dy;
  if (bx_i < 0 || by_i < 0 || bx_i >= i32(w) || by_i >= i32(h)) {
    return;
  }

  let bx = u32(bx_i);
  let by = u32(by_i);
  let a = y * w + x;
  let b = by * w + bx;

  if (locked_mask[a] != 0u || locked_mask[b] != 0u) {
    return;
  }

  let sa = perm[a];
  let sb = perm[b];

  let c_sa = src_colors[sa];
  let c_sb = src_colors[sb];
  let c_da = dst_colors[a];
  let c_db = dst_colors[b];

  var cur = color_dist_sq(c_sa, c_da) + color_dist_sq(c_sb, c_db);
  var swp = color_dist_sq(c_sb, c_da) + color_dist_sq(c_sa, c_db);

  if (params.prox_k > 0.0) {
    let pa = prev_pos[sa];
    let pb = prev_pos[sb];
    let pax = f32(pa & 65535u);
    let pay = f32(pa >> 16u);
    let pbx = f32(pb & 65535u);
    let pby = f32(pb >> 16u);

    let axf = f32(x);
    let ayf = f32(y);
    let bxf = f32(bx);
    let byf = f32(by);

    let dxa = pax - axf; let dya = pay - ayf;
    let dxb = pbx - bxf; let dyb = pby - byf;
    cur += params.prox_k * (dxa * dxa + dya * dya + dxb * dxb + dyb * dyb);

    let sxa = pbx - axf; let sya = pby - ayf;
    let sxb = pax - bxf; let syb = pay - byf;
    swp += params.prox_k * (sxa * sxa + sya * sya + sxb * sxb + syb * syb);
  }

  if (params.home_bonus > 0.0) {
    if (sa == a) { cur -= params.home_bonus; }
    if (sb == b) { cur -= params.home_bonus; }
    if (sb == a) { swp -= params.home_bonus; }
    if (sa == b) { swp -= params.home_bonus; }
  }

  if (swp < cur) {
    perm[a] = sb;
    perm[b] = sa;
  }
}
"#;

const UPDATE_PREV_WGSL: &str = r#"
struct SimpleParams {
  width: u32,
  count: u32,
  _p0: u32,
  _p1: u32,
};
@group(0) @binding(0) var<uniform> sp: SimpleParams;
@group(0) @binding(1) var<storage, read> perm: array<u32>;
@group(0) @binding(2) var<storage, read_write> prev_pos: array<u32>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let t = gid.x;
  if (t >= sp.count) { return; }
  let s = perm[t];
  let x = t % sp.width;
  let y = t / sp.width;
  prev_pos[s] = (y << 16u) | x;
}
"#;

const INVERT_PERM_WGSL: &str = r#"
struct SimpleParams {
  width: u32,
  count: u32,
  _p0: u32,
  _p1: u32,
};
@group(0) @binding(0) var<uniform> sp: SimpleParams;
@group(0) @binding(1) var<storage, read> perm: array<u32>;
@group(0) @binding(2) var<storage, read_write> inv_perm: array<u32>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let t = gid.x;
  if (t >= sp.count) { return; }
  inv_perm[perm[t]] = t;
}
"#;

#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
struct SwapParams {
    width: u32,
    height: u32,
    dx: i32,
    dy: i32,
    ox: u32,
    oy: u32,
    axis_mode: u32,
    stride: u32,
    prox_k: f32,
    home_bonus: f32,
    _pad0: f32,
    _pad1: f32,
}

#[derive(Clone, Copy)]
struct StrideStep {
    dx: i32,
    dy: i32,
    ox: u32,
    oy: u32,
    axis_mode: u32,
    stride: u32,
}

pub struct GpuSolverEngine {
    pub adapter_name: String,
    device: wgpu::Device,
    queue: wgpu::Queue,
    swap_bgl: wgpu::BindGroupLayout,
    swap_pipeline: wgpu::ComputePipeline,
    prev_pipeline: wgpu::ComputePipeline,
    invert_pipeline: wgpu::ComputePipeline,
}

pub struct ImageSolveOutput {
    pub source_to_target: Vec<u32>,
    pub snapshots: Vec<Vec<u32>>,
    pub avg_color_error: f64,
    pub moved_count: usize,
    pub elapsed_ms: u64,
    pub engine: String,
}

pub struct VideoSolveOutput {
    pub perms: Vec<Vec<u32>>,
    pub avg_color_error: f64,
    pub elapsed_ms: u64,
    pub engine: String,
}

impl GpuSolverEngine {
    pub fn try_new() -> Option<Self> {
        pollster::block_on(Self::init_async())
    }

    async fn init_async() -> Option<Self> {
        let instance = wgpu::Instance::default();
        let adapter = instance
            .request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::HighPerformance,
                compatible_surface: None,
                force_fallback_adapter: false,
            })
            .await?;

        let info = adapter.get_info();
        let adapter_name = format!("{} ({:?})", info.name, info.backend);

        let (device, queue) = adapter
            .request_device(
                &wgpu::DeviceDescriptor {
                    label: Some("ImageMorph Metal Device"),
                    required_features: wgpu::Features::empty(),
                    required_limits: wgpu::Limits::default(),
                    memory_hints: wgpu::MemoryHints::Performance,
                },
                None,
            )
            .await
            .ok()?;

        let swap_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("SwapBGL"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: true,
                        min_binding_size: NonZeroU64::new(std::mem::size_of::<SwapParams>() as u64),
                    },
                    count: None,
                },
                storage_entry(1, true),
                storage_entry(2, true),
                storage_entry(3, true),
                storage_entry(4, true),
                storage_entry(5, false),
            ],
        });

        let swap_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("SwapPipelineLayout"),
            bind_group_layouts: &[&swap_bgl],
            push_constant_ranges: &[],
        });

        let swap_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("SWAP_WGSL"),
            source: wgpu::ShaderSource::Wgsl(SWAP_WGSL.into()),
        });
        let swap_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("SwapPipeline"),
            layout: Some(&swap_layout),
            module: &swap_module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });

        let prev_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("UPDATE_PREV_WGSL"),
            source: wgpu::ShaderSource::Wgsl(UPDATE_PREV_WGSL.into()),
        });
        let prev_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("PrevPipeline"),
            layout: None,
            module: &prev_module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });

        let invert_module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("INVERT_PERM_WGSL"),
            source: wgpu::ShaderSource::Wgsl(INVERT_PERM_WGSL.into()),
        });
        let invert_pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("InvertPipeline"),
            layout: None,
            module: &invert_module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });

        Some(Self {
            adapter_name,
            device,
            queue,
            swap_bgl,
            swap_pipeline,
            prev_pipeline,
            invert_pipeline,
        })
    }

    pub fn solve_image(
        &self,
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
        let byte_len = (count * 4) as u64;

        let src_u32 = pack_rgba(src_rgba, count);
        let dst_u32 = pack_rgba(dst_rgba, count);
        let locked_u32 = build_locked_mask(src_rgba, dst_rgba, count, move_threshold);

        let mut init_perm = vec![0u32; count];
        let mut init_prev = vec![0u32; count];
        for i in 0..count {
            init_perm[i] = i as u32;
            let x = (i as u32) % width;
            let y = (i as u32) / width;
            init_prev[i] = (y << 16) | x;
        }

        let src_buf = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("src"),
            contents: bytemuck::cast_slice(&src_u32),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let dst_buf = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("dst"),
            contents: bytemuck::cast_slice(&dst_u32),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let lock_buf = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("lock"),
            contents: bytemuck::cast_slice(&locked_u32),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let prev_buf = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("prev"),
            contents: bytemuck::cast_slice(&init_prev),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let perm_buf = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("perm"),
            contents: bytemuck::cast_slice(&init_perm),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let inv_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("inv"),
            size: byte_len,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let read_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("read"),
            size: byte_len,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });

        let simple_uniform = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("simpleUniform"),
            contents: bytemuck::cast_slice(&[width, count as u32, 0u32, 0u32]),
            usage: wgpu::BufferUsages::UNIFORM,
        });

        let prox_k = if proximity_weight <= 0.001 {
            0.0
        } else {
            (proximity_weight.powf(3.0) * 850_000.0) / (2.0 * count as f32)
        };
        let home_bonus =
            proximity_weight.powf(2.5) * 1400.0 + move_threshold.powf(2.0) * 1600.0;

        let rounds = match quality {
            "fast" => 3,
            "high" => 10,
            _ => 6,
        };
        let max_frac = (0.52 * (1.0 - proximity_weight.powf(1.5) * 0.72)).max(0.15);
        let schedule = build_stride_schedule(width, height, rounds, max_frac);

        const UNIFORM_STRIDE: usize = 256;
        let batch_size = 48usize;
        let uniform_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("uniformRing"),
            size: (batch_size * UNIFORM_STRIDE) as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let swap_bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("swapBG"),
            layout: &self.swap_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::Buffer(wgpu::BufferBinding {
                        buffer: &uniform_buf,
                        offset: 0,
                        size: NonZeroU64::new(std::mem::size_of::<SwapParams>() as u64),
                    }),
                },
                wgpu::BindGroupEntry { binding: 1, resource: src_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: dst_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 3, resource: lock_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 4, resource: prev_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 5, resource: perm_buf.as_entire_binding() },
            ],
        });

        let invert_bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("invertBG"),
            layout: &self.invert_pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: simple_uniform.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: perm_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: inv_buf.as_entire_binding() },
            ],
        });

        let wg_x = (width + 15) / 16;
        let wg_y = (height + 15) / 16;
        let wg1d = ((count as u32) + 255) / 256;

        let mut snapshots = Vec::new();
        snapshots.push(init_perm);
        let total_batches = (schedule.len() + batch_size - 1) / batch_size;
        let max_snaps = if count > 300_000 { 4 } else { 8 };
        let snap_stride = (total_batches / max_snaps).max(1);

        for b in 0..total_batches {
            let start = b * batch_size;
            let n = (schedule.len() - start).min(batch_size);
            let ubytes = pack_uniform_batch(
                &schedule[start..start + n],
                width,
                height,
                prox_k,
                home_bonus,
                UNIFORM_STRIDE,
            );
            self.queue.write_buffer(&uniform_buf, 0, &ubytes);

            let mut enc = self.device.create_command_encoder(&Default::default());
            {
                let mut pass = enc.begin_compute_pass(&Default::default());
                pass.set_pipeline(&self.swap_pipeline);
                for i in 0..n {
                    pass.set_bind_group(0, &swap_bg, &[(i * UNIFORM_STRIDE) as u32]);
                    pass.dispatch_workgroups(wg_x, wg_y, 1);
                }
            }
            self.queue.submit(Some(enc.finish()));

            if b % snap_stride == 0 && b + 1 < total_batches {
                snapshots.push(self.readback_inverted(&invert_bg, &inv_buf, &read_buf, byte_len, wg1d));
            }
        }

        let source_to_target =
            self.readback_inverted(&invert_bg, &inv_buf, &read_buf, byte_len, wg1d);
        snapshots.push(source_to_target.clone());

        let (avg_color_error, moved_count) =
            compute_stats(&source_to_target, src_rgba, dst_rgba, count);

        ImageSolveOutput {
            source_to_target,
            snapshots,
            avg_color_error,
            moved_count,
            elapsed_ms: t0.elapsed().as_millis() as u64,
            engine: format!("Metal GPU ({})", self.adapter_name),
        }
    }

    pub fn solve_video(
        &self,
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
        let byte_len = (count * 4) as u64;
        let has_custom = palette_rgba.is_some();
        let conserved = palette_rgba.unwrap_or(&frames_rgba[0]);

        let src_u32 = pack_rgba(conserved, count);
        let empty_lock = vec![0u32; count];
        let mut init_perm = vec![0u32; count];
        let mut init_prev = vec![0u32; count];
        for i in 0..count {
            init_perm[i] = i as u32;
            init_prev[i] = (((i as u32) / width) << 16) | ((i as u32) % width);
        }

        let src_buf = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("v_src"),
            contents: bytemuck::cast_slice(&src_u32),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let dst_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("v_dst"),
            size: byte_len,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let lock_buf = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("v_lock"),
            contents: bytemuck::cast_slice(&empty_lock),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let prev_buf = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("v_prev"),
            contents: bytemuck::cast_slice(&init_prev),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let perm_buf = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("v_perm"),
            contents: bytemuck::cast_slice(&init_perm),
            usage: wgpu::BufferUsages::STORAGE,
        });
        let inv_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("v_inv"),
            size: byte_len,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let read_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("v_read"),
            size: byte_len,
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });

        let simple_uniform = self.device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("v_simple"),
            contents: bytemuck::cast_slice(&[width, count as u32, 0u32, 0u32]),
            usage: wgpu::BufferUsages::UNIFORM,
        });

        let prox_k = if proximity_weight <= 0.001 {
            0.0
        } else {
            (proximity_weight.powf(2.4) * 900_000.0) / (2.0 * count as f32)
        };

        let normal_rounds = match quality {
            "fast" => 1,
            "high" => 4,
            _ => 2,
        };
        let normal_sched = build_stride_schedule(
            width,
            height,
            normal_rounds,
            (0.42 - proximity_weight * 0.16).max(0.18),
        );
        let first_sched =
            build_stride_schedule(width, height, (normal_rounds * 2).max(4), 0.5);

        const UNIFORM_STRIDE: usize = 256;
        let max_passes = normal_sched.len().max(first_sched.len());
        let uniform_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("v_uniform"),
            size: (max_passes * UNIFORM_STRIDE) as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let normal_ubytes =
            pack_uniform_batch(&normal_sched, width, height, prox_k, 0.0, UNIFORM_STRIDE);
        let first_ubytes =
            pack_uniform_batch(&first_sched, width, height, prox_k * 0.35, 0.0, UNIFORM_STRIDE);

        let swap_bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("v_swapBG"),
            layout: &self.swap_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::Buffer(wgpu::BufferBinding {
                        buffer: &uniform_buf,
                        offset: 0,
                        size: NonZeroU64::new(std::mem::size_of::<SwapParams>() as u64),
                    }),
                },
                wgpu::BindGroupEntry { binding: 1, resource: src_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: dst_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 3, resource: lock_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 4, resource: prev_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 5, resource: perm_buf.as_entire_binding() },
            ],
        });

        let prev_bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("v_prevBG"),
            layout: &self.prev_pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: simple_uniform.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: perm_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: prev_buf.as_entire_binding() },
            ],
        });

        let invert_bg = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("v_invertBG"),
            layout: &self.invert_pipeline.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: simple_uniform.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: perm_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: inv_buf.as_entire_binding() },
            ],
        });

        let wg_x = (width + 15) / 16;
        let wg_y = (height + 15) / 16;
        let wg1d = ((count as u32) + 255) / 256;

        let mut perms = Vec::with_capacity(frames_rgba.len() + 1);
        if !has_custom || include_palette_intro {
            perms.push(init_perm);
        }
        if !has_custom {
            self.queue.write_buffer(&uniform_buf, 0, &normal_ubytes);
        }

        let start_idx = if has_custom { 0 } else { 1 };
        let mut err_sum = 0.0;
        let mut err_count = 0usize;

        for f in start_idx..frames_rgba.len() {
            let is_first_custom = has_custom && f == 0;
            let sched_len = if is_first_custom {
                self.queue.write_buffer(&uniform_buf, 0, &first_ubytes);
                first_sched.len()
            } else {
                if has_custom && f == 1 {
                    self.queue.write_buffer(&uniform_buf, 0, &normal_ubytes);
                }
                normal_sched.len()
            };

            let dst_u32 = pack_rgba(&frames_rgba[f], count);
            self.queue.write_buffer(&dst_buf, 0, bytemuck::cast_slice(&dst_u32));

            let mut enc = self.device.create_command_encoder(&Default::default());
            {
                let mut pass = enc.begin_compute_pass(&Default::default());
                pass.set_pipeline(&self.prev_pipeline);
                pass.set_bind_group(0, &prev_bg, &[]);
                pass.dispatch_workgroups(wg1d, 1, 1);

                pass.set_pipeline(&self.swap_pipeline);
                for i in 0..sched_len {
                    pass.set_bind_group(0, &swap_bg, &[(i * UNIFORM_STRIDE) as u32]);
                    pass.dispatch_workgroups(wg_x, wg_y, 1);
                }

                pass.set_pipeline(&self.invert_pipeline);
                pass.set_bind_group(0, &invert_bg, &[]);
                pass.dispatch_workgroups(wg1d, 1, 1);
            }
            enc.copy_buffer_to_buffer(&inv_buf, 0, &read_buf, 0, byte_len);
            self.queue.submit(Some(enc.finish()));

            let s2t = self.map_read_u32(&read_buf);
            let (e, _) = compute_stats(&s2t, conserved, &frames_rgba[f], count);
            err_sum += e;
            err_count += 1;
            perms.push(s2t);
        }

        VideoSolveOutput {
            perms,
            avg_color_error: if err_count > 0 { err_sum / err_count as f64 } else { 0.0 },
            elapsed_ms: t0.elapsed().as_millis() as u64,
            engine: format!("Metal GPU ({})", self.adapter_name),
        }
    }

    fn readback_inverted(
        &self,
        invert_bg: &wgpu::BindGroup,
        inv_buf: &wgpu::Buffer,
        read_buf: &wgpu::Buffer,
        byte_len: u64,
        wg1d: u32,
    ) -> Vec<u32> {
        let mut enc = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = enc.begin_compute_pass(&Default::default());
            pass.set_pipeline(&self.invert_pipeline);
            pass.set_bind_group(0, invert_bg, &[]);
            pass.dispatch_workgroups(wg1d, 1, 1);
        }
        enc.copy_buffer_to_buffer(inv_buf, 0, read_buf, 0, byte_len);
        self.queue.submit(Some(enc.finish()));
        self.map_read_u32(read_buf)
    }

    fn map_read_u32(&self, read_buf: &wgpu::Buffer) -> Vec<u32> {
        let slice = read_buf.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |res| {
            let _ = tx.send(res);
        });
        self.device.poll(wgpu::Maintain::Wait);
        rx.recv().unwrap().unwrap();
        let data = slice.get_mapped_range();
        let out: Vec<u32> = bytemuck::cast_slice(&data).to_vec();
        drop(data);
        read_buf.unmap();
        out
    }
}

fn storage_entry(binding: u32, read_only: bool) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn pack_rgba(rgba: &[u8], count: usize) -> Vec<u32> {
    let mut out = vec![0u32; count];
    for i in 0..count {
        let o = i * 4;
        out[i] = (rgba[o] as u32)
            | ((rgba[o + 1] as u32) << 8)
            | ((rgba[o + 2] as u32) << 16)
            | (255u32 << 24);
    }
    out
}

fn build_locked_mask(src: &[u8], dst: &[u8], count: usize, move_threshold: f32) -> Vec<u32> {
    let mut locked = vec![0u32; count];
    if move_threshold <= 0.001 {
        return locked;
    }
    let thresh_sq = move_threshold.powf(1.8) * 260_000.0;
    for i in 0..count {
        let o = i * 4;
        let dr = src[o] as f32 - dst[o] as f32;
        let dg = src[o + 1] as f32 - dst[o + 1] as f32;
        let db = src[o + 2] as f32 - dst[o + 2] as f32;
        let rm = (src[o] as f32 + dst[o] as f32) * 0.5;
        let d = (2.0 + rm * 0.00390625) * dr * dr
            + 4.0 * dg * dg
            + (2.0 + (255.0 - rm) * 0.00390625) * db * db;
        if d <= thresh_sq {
            locked[i] = 1;
        }
    }
    locked
}

fn build_stride_schedule(width: u32, height: u32, rounds: usize, max_frac: f32) -> Vec<StrideStep> {
    let mut passes = Vec::new();
    let max_dim = width.max(height);
    let mut rng: u32 = 1_234_567u32
        .wrapping_add(width.wrapping_mul(31))
        .wrapping_add(height.wrapping_mul(17));
    let mut rand_int = |max: u32| -> u32 {
        rng ^= rng << 13;
        rng ^= rng >> 17;
        rng ^= rng << 5;
        rng % max.max(1)
    };

    let mut strides = Vec::new();
    let mut s = ((max_dim as f32) * max_frac).floor().max(1.0) as u32;
    while s >= 1 {
        strides.push(s);
        if s == 1 {
            break;
        }
        s = ((s as f32) * 0.62).floor().max(1.0) as u32;
    }

    for _ in 0..rounds {
        for &stride in &strides {
            let ox = rand_int(stride * 2);
            let oy = rand_int(stride * 2);
            if stride < width {
                passes.push(StrideStep { dx: stride as i32, dy: 0, ox, oy: 0, axis_mode: 0, stride });
            }
            if stride < height {
                passes.push(StrideStep { dx: 0, dy: stride as i32, ox: 0, oy, axis_mode: 1, stride });
            }
            if stride < width && stride < height {
                passes.push(StrideStep {
                    dx: stride as i32,
                    dy: stride as i32,
                    ox: rand_int(stride * 2),
                    oy: 0,
                    axis_mode: 0,
                    stride,
                });
                passes.push(StrideStep {
                    dx: stride as i32,
                    dy: -(stride as i32),
                    ox: rand_int(stride * 2),
                    oy: 0,
                    axis_mode: 0,
                    stride,
                });
            }
        }
    }
    passes
}

fn pack_uniform_batch(
    steps: &[StrideStep],
    width: u32,
    height: u32,
    prox_k: f32,
    home_bonus: f32,
    stride_bytes: usize,
) -> Vec<u8> {
    let mut buf = vec![0u8; steps.len() * stride_bytes];
    for (i, st) in steps.iter().enumerate() {
        let p = SwapParams {
            width,
            height,
            dx: st.dx,
            dy: st.dy,
            ox: st.ox,
            oy: st.oy,
            axis_mode: st.axis_mode,
            stride: st.stride,
            prox_k,
            home_bonus,
            _pad0: 0.0,
            _pad1: 0.0,
        };
        let bytes = bytemuck::bytes_of(&p);
        let base = i * stride_bytes;
        buf[base..base + bytes.len()].copy_from_slice(bytes);
    }
    buf
}

pub fn compute_stats(
    source_to_target: &[u32],
    src_rgba: &[u8],
    dst_rgba: &[u8],
    count: usize,
) -> (f64, usize) {
    let stride = if count > 65_536 { 4 } else { 1 };
    let mut err_sum = 0.0f64;
    let mut moved = 0usize;
    let mut samples = 0usize;
    let mut s = 0usize;
    while s < count {
        let t = source_to_target[s] as usize;
        if t != s {
            moved += 1;
        }
        let so = s * 4;
        let to = t * 4;
        let dr = src_rgba[so] as f64 - dst_rgba[to] as f64;
        let dg = src_rgba[so + 1] as f64 - dst_rgba[to + 1] as f64;
        let db = src_rgba[so + 2] as f64 - dst_rgba[to + 2] as f64;
        err_sum += ((dr * dr + dg * dg + db * db) / 3.0).sqrt();
        samples += 1;
        s += stride;
    }
    (err_sum / samples.max(1) as f64, (moved * stride).min(count))
}
