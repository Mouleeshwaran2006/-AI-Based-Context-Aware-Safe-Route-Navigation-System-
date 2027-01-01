const sharp = require("sharp");
const ApiError = require("../utils/ApiError");

const MAX_DECODED_BYTES = 6 * 1024 * 1024;
const MAX_INPUT_PIXELS = 40_000_000; // refuse decompression bombs
const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp"]);

/**
 * Validate and re-encode an uploaded image.
 *  - checks the real image format (never trusts a file name or data-URL header)
 *  - applies the EXIF orientation, then drops ALL metadata (GPS, device, timestamps)
 *  - resizes to <= 1280 px and makes a 320 px thumbnail (keeps the free database small)
 */
async function processUpload(base64) {
  const cleaned = String(base64).replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    throw new ApiError(400, "The photo data is not valid base64.");
  }
  const input = Buffer.from(cleaned, "base64");
  if (input.length === 0 || input.length > MAX_DECODED_BYTES) {
    throw new ApiError(400, "The photo is empty or larger than 6 MB.");
  }

  let meta;
  try {
    meta = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).metadata();
  } catch {
    throw new ApiError(400, "That file is not a readable image.");
  }
  if (!ALLOWED_FORMATS.has(meta.format)) {
    throw new ApiError(400, "Only JPEG, PNG or WebP photos are accepted.");
  }

  try {
    const base = () => sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: "error" }).rotate();
    const image = await base()
      .resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 72, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    const thumb = await base()
      .resize({ width: 320, height: 320, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 60 })
      .toBuffer();
    return {
      image: { data: image.data, contentType: "image/jpeg" },
      thumb: { data: thumb, contentType: "image/jpeg" },
      width: image.info.width,
      height: image.info.height,
      bytes: image.data.length,
    };
  } catch {
    throw new ApiError(400, "That image could not be processed.");
  }
}

module.exports = { processUpload };
