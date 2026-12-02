import { expect, test } from "bun:test";
import { sniffImage } from "../src/server/images";
import { png } from "./png";

test("reads the type and size from the bytes", () => {
  expect(sniffImage(png(1280, 800))).toEqual({ mime: "image/png", width: 1280, height: 800 });

  const gif = new Uint8Array([...new TextEncoder().encode("GIF89a"), 0x40, 0x01, 0xf0, 0x00]);
  expect(sniffImage(gif)).toEqual({ mime: "image/gif", width: 320, height: 240 });

  // JPEG: start, an APP0 segment to skip, then the frame header with height 600 and width 900
  const jpeg = new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x58, 0x03, 0x84, 0x03,
  ]);
  expect(sniffImage(jpeg)).toEqual({ mime: "image/jpeg", width: 900, height: 600 });

  const webp = new Uint8Array(30);
  webp.set(new TextEncoder().encode("RIFF"), 0);
  webp.set(new TextEncoder().encode("WEBPVP8X"), 8);
  webp.set([0x7f, 0x02, 0x00, 0xdf, 0x01, 0x00], 24);
  expect(sniffImage(webp)).toEqual({ mime: "image/webp", width: 640, height: 480 });
});

test("refuses anything that isn't a picture we show", () => {
  expect(sniffImage(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
  expect(sniffImage(new TextEncoder().encode("<html><script>alert(1)</script>"))).toBeNull();
  expect(sniffImage(png(0, 10))).toBeNull();
  expect(sniffImage(new Uint8Array())).toBeNull();
});

