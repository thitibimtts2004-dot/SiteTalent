import sharp from "sharp";
import { OpsError } from "../ops-contract";
import { MAX_PORTRAIT_STORED, MAX_PORTRAIT_UPLOAD } from "./contracts";

/** Decode only known raster formats before re-encoding. Drop all original bytes and metadata. */
export async function sanitizePortrait(raw: Buffer) {
  if (!raw.length || raw.length > MAX_PORTRAIT_UPLOAD) {
    throw new OpsError(413, "รูปต้องมีขนาดไม่เกิน 6 MB");
  }
  const jpeg = raw[0] === 0xff && raw[1] === 0xd8 && raw[2] === 0xff;
  const png = raw.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const webp = raw.toString("ascii", 0, 4) === "RIFF" && raw.toString("ascii", 8, 12) === "WEBP";
  const invalid = () => new OpsError(422, "ใช้รูปนิ่ง JPG, PNG หรือ WebP ที่เปิดอ่านได้");
  if (!jpeg && !png && !webp) throw invalid();
  try {
    const decoder = sharp(raw, { limitInputPixels: 24_000_000, failOn: "warning" });
    const { format, pages = 1, width, height } = await decoder.metadata();
    if (format !== (jpeg ? "jpeg" : png ? "png" : "webp") || pages !== 1 || !width || !height ||
        width * height > 24_000_000 || width > 10_000 || height > 10_000) throw invalid();
    const image = (size: number, quality: number) => decoder.clone().rotate()
      .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" }).jpeg({ quality }).toBuffer();
    let safe = await image(512, 75);
    if (safe.length > MAX_PORTRAIT_STORED) safe = await image(320, 60);
    if (safe.length > MAX_PORTRAIT_STORED) throw invalid();
    return safe;
  } catch { throw invalid(); }
}
