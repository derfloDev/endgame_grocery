import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  compressImage,
  getScaledSize,
  ImageDecodeError,
  ImageTooLargeError,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_EDGE
} from "./imageCompression";

interface FakeCanvas {
  width: number;
  height: number;
  drawn: unknown[];
  calls: Array<{ type: string; quality: number }>;
}

const canvases: FakeCanvas[] = [];
let encode: (type: string, quality: number) => Blob;

class FakeOffscreenCanvas implements FakeCanvas {
  drawn: unknown[] = [];
  calls: Array<{ type: string; quality: number }> = [];
  constructor(public width: number, public height: number) {
    canvases.push(this);
  }
  getContext() {
    return { drawImage: (...args: unknown[]) => this.drawn.push(args) };
  }
  convertToBlob({ type, quality }: { type: string; quality: number }) {
    this.calls.push({ type, quality });
    return Promise.resolve(encode(type, quality));
  }
}

function blobOf(size: number, type: string): Blob {
  return new Blob([new Uint8Array(size)], { type });
}

describe("getScaledSize", () => {
  it("shrinks the long edge to the maximum and keeps the aspect ratio", () => {
    expect(getScaledSize(4000, 3000)).toEqual({ width: MAX_IMAGE_EDGE, height: 960 });
    expect(getScaledSize(3000, 4000)).toEqual({ width: 960, height: MAX_IMAGE_EDGE });
  });

  it("never upscales a small image", () => {
    expect(getScaledSize(640, 480)).toEqual({ width: 640, height: 480 });
  });
});

describe("compressImage", () => {
  const close = vi.fn();

  beforeEach(() => {
    canvases.length = 0;
    close.mockReset();
    encode = (type) => blobOf(1000, type);
    vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas);
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 4000, height: 3000, close })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("decodes with the EXIF orientation, scales and encodes WebP at 0.8", async () => {
    const result = await compressImage(blobOf(5_000_000, "image/jpeg"));

    expect(createImageBitmap).toHaveBeenCalledWith(expect.any(Blob), { imageOrientation: "from-image" });
    expect(canvases[0]).toMatchObject({ width: 1280, height: 960 });
    expect(canvases[0].calls).toEqual([{ type: "image/webp", quality: 0.8 }]);
    expect(result.type).toBe("image/webp");
    expect(close).toHaveBeenCalled();
  });

  it("falls back to JPEG when the browser cannot encode WebP", async () => {
    encode = (type) => blobOf(1000, type === "image/webp" ? "image/png" : type);

    const result = await compressImage(blobOf(10, "image/png"));

    expect(result.type).toBe("image/jpeg");
    expect(canvases[0].calls).toEqual([
      { type: "image/webp", quality: 0.8 },
      { type: "image/jpeg", quality: 0.8 }
    ]);
  });

  it("lowers the quality while the result is larger than the limit", async () => {
    encode = (type, quality) => blobOf(quality > 0.5 ? MAX_IMAGE_BYTES + 1 : 500, type);

    const result = await compressImage(blobOf(10, "image/jpeg"));

    expect(result.size).toBe(500);
    expect(canvases[0].calls.map((call) => call.quality)).toEqual([0.8, 0.6, 0.4]);
  });

  it("throws ImageTooLargeError when even the lowest quality is too large", async () => {
    encode = (type) => blobOf(MAX_IMAGE_BYTES + 1, type);

    await expect(compressImage(blobOf(10, "image/jpeg"))).rejects.toBeInstanceOf(ImageTooLargeError);
  });

  it("throws ImageDecodeError for files the browser cannot decode", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => { throw new DOMException("bad", "InvalidStateError"); }));

    await expect(compressImage(blobOf(10, "image/heic"))).rejects.toBeInstanceOf(ImageDecodeError);
  });

  it("throws ImageDecodeError for files that are not images", async () => {
    await expect(compressImage(blobOf(10, "text/plain"))).rejects.toBeInstanceOf(ImageDecodeError);
    expect(createImageBitmap).not.toHaveBeenCalled();
  });
});
