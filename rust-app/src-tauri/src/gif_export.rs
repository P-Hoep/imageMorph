//! Native Rust high-speed GIF89a Boomerang / Looping encoder using the `gif` crate.

use gif::{Encoder, Frame, Repeat};

pub fn encode_looping_gif(
    width: u16,
    height: u16,
    mut frames_rgba: Vec<Vec<u8>>,
    frame_order: &[usize],
    delays_cs: &[u16],
) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity((width as usize) * (height as usize) * 2);
    {
        let mut encoder = Encoder::new(&mut out, width, height, &[])
            .map_err(|e| format!("GIF init failed: {e}"))?;
        encoder
            .set_repeat(Repeat::Infinite)
            .map_err(|e| format!("GIF repeat failed: {e}"))?;

        for (i, &frame_idx) in frame_order.iter().enumerate() {
            let mut pixels = frames_rgba[frame_idx].clone();
            let mut frame = Frame::from_rgba_speed(width, height, &mut pixels, 10);
            frame.delay = delays_cs.get(i).copied().unwrap_or(5).max(2);
            encoder
                .write_frame(&frame)
                .map_err(|e| format!("GIF write frame {i} failed: {e}"))?;
        }
    }
    frames_rgba.clear();
    Ok(out)
}
