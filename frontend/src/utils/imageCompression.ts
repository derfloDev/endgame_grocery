/** Long edge of a stored photo, in pixels. Larger photos are scaled down, smaller ones are kept. */
export const MAX_IMAGE_EDGE = 1280;
/** The server's limit for one photo (1 MiB). */
export const MAX_IMAGE_BYTES = 1024 * 1024;

const QUALITY_STEPS = [0.8, 0.6, 0.4];

/** The browser cannot read the file as an image (for example HEIC in Chrome, or not an image). */
export class ImageDecodeError extends Error {
  constructor(cause?: unknown) {
    super("The image could not be read.", { cause });
    this.name = "ImageDecodeError";
  }
}

/** Even at the lowest quality the photo is larger than {@link MAX_IMAGE_BYTES}. */
export class ImageTooLargeError extends Error {
  constructor() {
    super("The image is too large.");
    this.name = "ImageTooLargeError";
  }
}

interface DrawingSurface {
  context: { drawImage: (image: CanvasImageSource, x: number, y: number, width: number, height: number) => void };
  encode: (type: string, quality: number) => Promise<Blob>;
}

/** Size that fits the long edge into {@link MAX_IMAGE_EDGE}, keeping the aspect ratio; never larger. */
export function getScaledSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(width, height));

  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function createSurface(width: number, height: number): DrawingSurface {
  // Prefer OffscreenCanvas: it encodes without touching the DOM.
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");

    if (!context) throw new ImageDecodeError();
    return { context, encode: (type, quality) => canvas.convertToBlob({ type, quality }) };
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");

  if (!context) throw new ImageDecodeError();
  return {
    context,
    encode: (type, quality) =>
      new Promise((resolve, reject) => {
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new ImageDecodeError())), type, quality);
      })
  };
}

/**
 * Turns a photo from the camera, the gallery or the clipboard into what the server stores: the
 * long edge at most {@link MAX_IMAGE_EDGE} px, WebP (JPEG where the browser cannot encode WebP)
 * and at most {@link MAX_IMAGE_BYTES}. Decoding applies the EXIF orientation, and re-encoding drops
 * all metadata, including the location.
 *
 * @throws ImageDecodeError when the file cannot be read as an image.
 * @throws ImageTooLargeError when the result stays above the limit even at the lowest quality.
 */
export async function compressImage(file: Blob): Promise<Blob> {
  if (file.type && !file.type.startsWith("image/")) {
    throw new ImageDecodeError();
  }

  let bitmap: ImageBitmap;

  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch (error) {
    throw new ImageDecodeError(error);
  }

  try {
    const { width, height } = getScaledSize(bitmap.width, bitmap.height);
    const surface = createSurface(width, height);
    surface.context.drawImage(bitmap, 0, 0, width, height);
    let type = "image/webp";

    for (const quality of QUALITY_STEPS) {
      let blob = await surface.encode(type, quality);

      // A browser that cannot encode WebP silently returns PNG: use JPEG from then on.
      if (blob.type !== type && type === "image/webp") {
        type = "image/jpeg";
        blob = await surface.encode(type, quality);
      }

      if (blob.size <= MAX_IMAGE_BYTES) {
        return blob;
      }
    }

    throw new ImageTooLargeError();
  } finally {
    bitmap.close();
  }
}
