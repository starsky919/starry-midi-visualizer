// Copyright 2026 StarSky919
// SPDX-License-Identifier: GPL-3.0-only

export function packRGBA(r, g, b, a = 255) {
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

export function parseColor(hex) {
  if (!hex) return 0;
  let s = hex.replace(/^(#|0x)/i, '');
  if (s.length === 3) {
    s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
  }
  if (s.length !== 6) return 0;
  const r = parseInt(s.slice(0, 2), 16);
  const g = parseInt(s.slice(2, 4), 16);
  const b = parseInt(s.slice(4, 6), 16);
  return packRGBA(r, g, b, 255);
}

export function mixRGB(base, over, alpha) {
  const inv = 255 - alpha;
  const br = base & 0xFF;
  const bg = (base >>> 8) & 0xFF;
  const bb = (base >>> 16) & 0xFF;

  const or = over & 0xFF;
  const og = (over >>> 8) & 0xFF;
  const ob = (over >>> 16) & 0xFF;

  const r = ((or * alpha + br * inv) / 255) | 0;
  const g = ((og * alpha + bg * inv) / 255) | 0;
  const b = ((ob * alpha + bb * inv) / 255) | 0;

  return packRGBA(r, g, b, 255);
}

export class Canvas {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.pix = new Uint32Array(width * height);
  }

  clear(color) {
    this.pix.fill(color);
  }

  fill(x, y, w, h, color) {
    if (w <= 0 || h <= 0) return;

    let x0 = x | 0;
    let y0 = y | 0;
    let x1 = x0 + (w | 0);
    let y1 = y0 + (h | 0);

    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > this.width) x1 = this.width;
    if (y1 > this.height) y1 = this.height;
    if (x0 >= x1 || y0 >= y1) return;

    const pix = this.pix;
    const width = this.width;
    const fillW = x1 - x0;
    let idx = y0 * width + x0;

    for (let row = y0; row < y1; row++) {
      pix.fill(color, idx, idx + fillW);
      idx += width;
    }
  }

  fillBordered(x, y, w, h, bw, borderColor, fillColor) {
    if (w <= 0 || h <= 0) return;

    const x0 = x | 0;
    const y0 = y | 0;
    const x1 = x0 + (w | 0);
    const y1 = y0 + (h | 0);
    const cx0 = x0 < 0 ? 0 : x0;
    const cy0 = y0 < 0 ? 0 : y0;
    const cx1 = x1 > this.width ? this.width : x1;
    const cy1 = y1 > this.height ? this.height : y1;
    if (cx0 >= cx1 || cy0 >= cy1) return;

    const pix = this.pix;
    const width = this.width;
    const ix0 = x0 + bw;
    const ix1 = x1 - bw;
    const iy0 = y0 + bw;
    const iy1 = y1 - bw;

    const fillStart = ix0 < 0 ? 0 : ix0;
    const fillEnd = ix1 > this.width ? this.width : ix1;
    const topEnd = iy0 < cy1 ? (iy0 > cy0 ? iy0 : cy0) : cy1;
    const botStart = iy1 > cy0 ? (iy1 < cy1 ? iy1 : cy1) : cy0;

    const outerW = cx1 - cx0;
    let idx = cy0 * width + cx0;
    for (let row = cy0; row < topEnd; row++) {
      pix.fill(borderColor, idx, idx + outerW);
      idx += width;
    }

    const leftBorderEnd = fillStart < cx1 ? fillStart : cx1;
    const rightBorderStart = fillEnd > cx0 ? fillEnd : cx0;

    for (let row = topEnd; row < botStart; row++) {
      const rowBase = row * width;
      for (let px = cx0; px < leftBorderEnd; px++) pix[rowBase + px] = borderColor;
      if (fillStart < fillEnd) pix.fill(fillColor, rowBase + fillStart, rowBase + fillEnd);
      for (let px = rightBorderStart; px < cx1; px++) pix[rowBase + px] = borderColor;
    }

    idx = botStart * width + cx0;
    for (let row = botStart; row < cy1; row++) {
      pix.fill(borderColor, idx, idx + outerW);
      idx += width;
    }
  }

  drawImage32(src, srcW, srcH, dx = 0, dy = 0) {
    const maxW = Math.min(srcW, this.width - dx);
    const maxH = Math.min(srcH, this.height - dy);
    if (maxW <= 0 || maxH <= 0) return;

    const pix = this.pix;
    const width = this.width;

    for (let y = 0; y < maxH; y++) {
      const dstRow = (dy + y) * width + dx;
      const srcRow = y * srcW;
      for (let x = 0; x < maxW; x++) {
        const p = src[srcRow + x];
        if ((p >>> 24) >= 128) {
          pix[dstRow + x] = p | 0xFF000000;
        }
      }
    }
  }

  toBuffer() {
    return Buffer.from(this.pix.buffer, this.pix.byteOffset, this.pix.byteLength);
  }
}

export default Canvas;
