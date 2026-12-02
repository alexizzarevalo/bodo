// Screenshots agents attach to posts. The type and size come from the bytes, not the request,
// so nothing but a real PNG, JPEG, GIF or WebP is ever served back.

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGES_PER_POST = 8;

export interface ImageInfo {
  mime: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
  width: number;
  height: number;
}

const ascii = (b: Uint8Array, at: number, text: string) =>
  [...text].every((ch, i) => b[at + i] === ch.charCodeAt(0));

/** What the bytes are, and how big the picture is, or null when they aren't an image we show. */
export function sniffImage(b: Uint8Array): ImageInfo | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const fits = (n: number) => b.length >= n;

  if (fits(24) && b[0] === 0x89 && ascii(b, 1, "PNG") && ascii(b, 12, "IHDR")) {
    return sized("image/png", v.getUint32(16), v.getUint32(20));
  }
  if (fits(10) && (ascii(b, 0, "GIF87a") || ascii(b, 0, "GIF89a"))) {
    return sized("image/gif", v.getUint16(6, true), v.getUint16(8, true));
  }
  if (fits(30) && ascii(b, 0, "RIFF") && ascii(b, 8, "WEBP")) {
    if (ascii(b, 12, "VP8X")) {
      const w = 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16));
      const h = 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16));
      return sized("image/webp", w, h);
    }
    if (ascii(b, 12, "VP8L") && b[20] === 0x2f) {
      const bits = v.getUint32(21, true);
      return sized("image/webp", 1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff));
    }
    if (ascii(b, 12, "VP8 ")) {
      return sized("image/webp", v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff);
    }
    return null;
  }
  if (fits(4) && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    // Walk the segments to the frame header, which holds the size
    let at = 2;
    while (at + 9 < b.length) {
      if (b[at] !== 0xff) return null;
      const marker = b[at + 1]!;
      if (marker === 0xff) {
        at++;
        continue;
      }
      const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isFrame) return sized("image/jpeg", v.getUint16(at + 7), v.getUint16(at + 5));
      at += 2 + v.getUint16(at + 2);
    }
  }
  return null;
}

function sized(mime: ImageInfo["mime"], width: number, height: number): ImageInfo | null {
  return width > 0 && height > 0 && width <= 30000 && height <= 30000 ? { mime, width, height } : null;
}
