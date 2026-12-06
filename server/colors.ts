// "Monochrome" support: how much of a model's colour matches a backdrop.
// We decode the model's 64px PNG (from api.changes.tg), build a hue histogram
// and compare it with the backdrop's centre colour.

import { inflateSync } from 'node:zlib';

interface Image {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel. */
  data: Uint8Array;
}

/** Minimal PNG decoder: 8-bit, non-interlaced, all colour types. */
export function decodePng(buf: Buffer): Image | null {
  if (buf.readUInt32BE(0) !== 0x89504e47) return null;
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette: Buffer | null = null;
  let trns: Buffer | null = null;
  const idat: Buffer[] = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      bitDepth = body[8];
      colorType = body[9];
      interlace = body[12];
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (bitDepth !== 8 || interlace !== 0) return null;
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType as 0 | 2 | 3 | 4 | 6];
  if (!channels) return null;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = new Uint8Array(width * height * 4);
  let prev = new Uint8Array(stride);
  let p = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[p++];
    const line = new Uint8Array(raw.subarray(p, p + stride));
    p += stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      let v = line[i];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      line[i] = v & 0xff;
    }
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const s = x * channels;
      if (colorType === 6) out.set(line.subarray(s, s + 4), o);
      else if (colorType === 2) {
        out[o] = line[s];
        out[o + 1] = line[s + 1];
        out[o + 2] = line[s + 2];
        out[o + 3] = 255;
      } else if (colorType === 0 || colorType === 4) {
        out[o] = out[o + 1] = out[o + 2] = line[s];
        out[o + 3] = colorType === 4 ? line[s + 1] : 255;
      } else if (colorType === 3 && palette) {
        const idx = line[s];
        out[o] = palette[idx * 3];
        out[o + 1] = palette[idx * 3 + 1];
        out[o + 2] = palette[idx * 3 + 2];
        out[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
      }
    }
    prev = line;
  }
  return { width, height, data: out };
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

export const HUE_BINS = 36;
const GRAY_BIN = HUE_BINS;

function isGray(s: number, l: number) {
  return s < 0.18 || l < 0.1 || l > 0.93;
}

/** 36 hue bins (10° each) + 1 bin for grey/black/white, weights sum to 1. */
export function hueHistogram(img: Image): number[] {
  const bins = new Array<number>(HUE_BINS + 1).fill(0);
  let total = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3];
    if (a < 128) continue;
    const [h, s, l] = rgbToHsl(img.data[i], img.data[i + 1], img.data[i + 2]);
    const w = a / 255;
    if (isGray(s, l)) bins[GRAY_BIN] += w;
    else bins[Math.min(HUE_BINS - 1, Math.floor(h / (360 / HUE_BINS)))] += w;
    total += w;
  }
  return total ? bins.map((v) => Math.round((v / total) * 1000) / 1000) : bins;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Share (0..100) of the model's opaque pixels in the backdrop's colour family. */
export function backdropMatch(hist: number[], backdropCenterHex: string): number {
  const [h, s, l] = rgbToHsl(...hexToRgb(backdropCenterHex));
  if (isGray(s, l)) return Math.round(hist[GRAY_BIN] * 100);
  const width = 360 / HUE_BINS;
  let sum = 0;
  for (let i = 0; i < HUE_BINS; i++) {
    const center = i * width + width / 2;
    const d = Math.abs(((center - h + 540) % 360) - 180);
    if (d <= 25) sum += hist[i];
  }
  return Math.round(sum * 100);
}
