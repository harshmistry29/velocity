/* Lightweight Pure-TypeScript Animated GIF89a Encoder */

function quantizeFrame(rgba: Uint8ClampedArray): { palette: Uint8Array; indices: Uint8Array } {
  // Fast uniform 6x6x6 RGB web-safe-ish 216-color palette (leaves room for 256 table)
  const palette = new Uint8Array(256 * 3);
  let p = 0;
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        palette[p++] = Math.round((r * 255) / 5);
        palette[p++] = Math.round((g * 255) / 5);
        palette[p++] = Math.round((b * 255) / 5);
      }
    }
  }
  const pixels = rgba.length / 4;
  const indices = new Uint8Array(pixels);
  for (let i = 0; i < pixels; i++) {
    const r = Math.round((rgba[i * 4] * 5) / 255);
    const g = Math.round((rgba[i * 4 + 1] * 5) / 255);
    const b = Math.round((rgba[i * 4 + 2] * 5) / 255);
    indices[i] = r * 36 + g * 6 + b;
  }
  return { palette, indices };
}

function lzwEncode(indices: Uint8Array, minCodeSize = 8): number[] {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  const dict = new Map<string, number>();

  const resetDict = () => {
    dict.clear();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  const outBytes: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;

  const writeBits = (code: number, size: number) => {
    bitBuf |= code << bitCount;
    bitCount += size;
    while (bitCount >= 8) {
      outBytes.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  writeBits(clearCode, codeSize);
  let prefix = String(indices[0]);

  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const combined = `${prefix},${k}`;
    if (dict.has(combined)) {
      prefix = combined;
    } else {
      const prefixCode = prefix.includes(',') ? dict.get(prefix)! : Number(prefix);
      writeBits(prefixCode, codeSize);
      if (nextCode < 4096) {
        dict.set(combined, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) codeSize++;
      } else {
        writeBits(clearCode, codeSize);
        resetDict();
      }
      prefix = String(k);
    }
  }

  const lastCode = prefix.includes(',') ? dict.get(prefix)! : Number(prefix);
  writeBits(lastCode, codeSize);
  writeBits(eoiCode, codeSize);
  if (bitCount > 0) outBytes.push(bitBuf & 0xff);
  return outBytes;
}

export function encodeAnimatedGif(
  frames: ImageData[],
  width: number,
  height: number,
  delayCs = 10
): Blob {
  const bytes: number[] = [];
  const pushStr = (s: string) => {
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
  };
  const pushU16 = (v: number) => {
    bytes.push(v & 0xff, (v >> 8) & 0xff);
  };

  // Header
  pushStr('GIF89a');
  pushU16(width);
  pushU16(height);
  bytes.push(0xf7, 0x00, 0x00); // Global color table, 256 colors

  const first = quantizeFrame(frames[0].data);
  for (let i = 0; i < first.palette.length; i++) bytes.push(first.palette[i]);

  // Netscape looping application extension
  bytes.push(0x21, 0xff, 0x0b);
  pushStr('NETSCAPE2.0');
  bytes.push(0x03, 0x01, 0x00, 0x00, 0x00);

  for (const frame of frames) {
    const { indices } = quantizeFrame(frame.data);
    // Graphic Control Extension
    bytes.push(0x21, 0xf9, 0x04, 0x00);
    pushU16(delayCs);
    bytes.push(0x00, 0x00);

    // Image Descriptor
    bytes.push(0x2c);
    pushU16(0);
    pushU16(0);
    pushU16(width);
    pushU16(height);
    bytes.push(0x00);

    // LZW Image Data
    const minCode = 8;
    bytes.push(minCode);
    const lzw = lzwEncode(indices, minCode);
    for (let i = 0; i < lzw.length; i += 255) {
      const sub = lzw.slice(i, i + 255);
      bytes.push(sub.length, ...sub);
    }
    bytes.push(0x00);
  }

  bytes.push(0x3b); // Trailer
  return new Blob([new Uint8Array(bytes)], { type: 'image/gif' });
}
