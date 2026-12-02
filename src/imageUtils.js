/**
 * Utilities for loading, cropping, and sampling images onto an N x N pixel grid.
 */

export function loadImageFromFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to decode image file.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Samples an HTMLImageElement or HTMLCanvasElement into a square `size x size`
 * RGBA Uint8ClampedArray using the chosen crop mode ('cover' | 'contain' | 'stretch').
 */
export function sampleImageToGrid(source, size, cropMode = 'cover') {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const sw = source.naturalWidth || source.width;
  const sh = source.naturalHeight || source.height;

  ctx.fillStyle = '#0b0d14';
  ctx.fillRect(0, 0, size, size);

  if (cropMode === 'stretch') {
    ctx.drawImage(source, 0, 0, sw, sh, 0, 0, size, size);
  } else if (cropMode === 'contain') {
    const scale = Math.min(size / sw, size / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    const dx = (size - dw) * 0.5;
    const dy = (size - dh) * 0.5;
    ctx.drawImage(source, 0, 0, sw, sh, dx, dy, dw, dh);
  } else {
    // 'cover' (center-crop square)
    const side = Math.min(sw, sh);
    const sx = (sw - side) * 0.5;
    const sy = (sh - side) * 0.5;
    ctx.drawImage(source, sx, sy, side, side, 0, 0, size, size);
  }

  return ctx.getImageData(0, 0, size, size).data;
}

/**
 * Samples an HTMLImageElement or HTMLCanvasElement into a rectangular `width x height`
 * RGBA Uint8ClampedArray preserving cover/contain/stretch framing.
 */
export function sampleImageToRect(source, width, height, cropMode = 'cover') {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const sw = source.naturalWidth || source.width;
  const sh = source.naturalHeight || source.height;

  ctx.fillStyle = '#0b0d14';
  ctx.fillRect(0, 0, width, height);

  if (cropMode === 'stretch') {
    ctx.drawImage(source, 0, 0, sw, sh, 0, 0, width, height);
  } else if (cropMode === 'contain') {
    const scale = Math.min(width / sw, height / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    ctx.drawImage(source, 0, 0, sw, sh, (width - dw) * 0.5, (height - dh) * 0.5, dw, dh);
  } else {
    // 'cover' (aspect-aware center crop)
    const scale = Math.max(width / sw, height / sh);
    const cropW = width / scale;
    const cropH = height / scale;
    const sx = (sw - cropW) * 0.5;
    const sy = (sh - cropH) * 0.5;
    ctx.drawImage(source, sx, sy, cropW, cropH, 0, 0, width, height);
  }

  return ctx.getImageData(0, 0, width, height).data;
}

/**
 * Renders a preview thumbnail data URL for an HTMLImageElement or HTMLCanvasElement.
 */
export function renderThumbnailDataUrl(source, thumbSize = 180, cropMode = 'cover') {
  const canvas = document.createElement('canvas');
  canvas.width = thumbSize;
  canvas.height = thumbSize;
  const ctx = canvas.getContext('2d');
  const sw = source.naturalWidth || source.width;
  const sh = source.naturalHeight || source.height;

  ctx.fillStyle = '#0b0d14';
  ctx.fillRect(0, 0, thumbSize, thumbSize);

  if (cropMode === 'stretch') {
    ctx.drawImage(source, 0, 0, sw, sh, 0, 0, thumbSize, thumbSize);
  } else if (cropMode === 'contain') {
    const scale = Math.min(thumbSize / sw, thumbSize / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    ctx.drawImage(source, 0, 0, sw, sh, (thumbSize - dw) * 0.5, (thumbSize - dh) * 0.5, dw, dh);
  } else {
    const side = Math.min(sw, sh);
    const sx = (sw - side) * 0.5;
    const sy = (sh - side) * 0.5;
    ctx.drawImage(source, sx, sy, side, side, 0, 0, thumbSize, thumbSize);
  }

  return canvas.toDataURL('image/png');
}
