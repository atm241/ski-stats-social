import { deflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { decodePngRgb, lonLatToTile, terrariumElevationM } from "./terrarium";

/** Builds a minimal valid 2x2 8-bit RGB PNG in memory for testing our zero-dep PNG decoder. */
function makeRgbPng(width: number, height: number, rgb: Uint8Array): Uint8Array {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (b: Uint8Array) => {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
    return out;
  };

  const ihdr = new Uint8Array(13);
  const ihdv = new DataView(ihdr.buffer);
  ihdv.setUint32(0, width, false);
  ihdv.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB

  const stride = width * 3;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    raw.set(rgb.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const idat = deflateSync(raw);
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1 = chunk("IHDR", ihdr);
  const c2 = chunk("IDAT", new Uint8Array(idat));
  const c3 = chunk("IEND", new Uint8Array(0));
  const full = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  full.set(sig, 0);
  full.set(c1, sig.length);
  full.set(c2, sig.length + c1.length);
  full.set(c3, sig.length + c1.length + c2.length);
  return full;
}

describe("On-Demand Global Terrarium DEM Decoder", () => {
  it("decodes RGB PNG pixels and converts Terrarium RGB to exact elevation in meters", () => {
    // 2500m -> 2500 + 32768 = 35268 -> R = 137, G = 196, B = 0
    const pixels = new Uint8Array([137, 196, 0, 140, 0, 0, 130, 50, 128, 128, 0, 0]);
    const png = makeRgbPng(2, 2, pixels);
    const decoded = decodePngRgb(png);
    expect(decoded.width).toBe(2);
    expect(decoded.height).toBe(2);
    expect(terrariumElevationM(decoded.rgb[0], decoded.rgb[1], decoded.rgb[2])).toBeCloseTo(2500, 1);
    expect(terrariumElevationM(decoded.rgb[9], decoded.rgb[10], decoded.rgb[11])).toBe(0);
  });

  it("maps global ski coordinates to valid Web Mercator tiles", () => {
    const chamonix = lonLatToTile(6.8694, 45.9237, 12);
    expect(chamonix.tx).toBeGreaterThan(2000);
    expect(chamonix.ty).toBeGreaterThan(1400);
  });
});
