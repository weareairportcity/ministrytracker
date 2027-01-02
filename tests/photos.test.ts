import { rm } from "node:fs/promises";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { photoType, readPhoto, savePhoto } from "@/server/photos";

process.env.PHOTO_DIR = "data/photos-test";
afterAll(() => rm("data/photos-test", { recursive: true, force: true }));
const grey = () => sharp({ create: { width: 3000, height: 1000, channels: 3, background: "#888" } });

describe("meeting photos", () => {
  it("keeps every photo as a small WebP, whatever was sent", async () => {
    for (const bytes of [await grey().jpeg().withExif({ IFD3: { GPSLatitudeRef: "N" } }).toBuffer(), await grey().png().toBuffer(), await grey().webp().toBuffer()]) {
      const key = await savePhoto("x", bytes), m = await sharp(await readPhoto(key)).metadata();
      expect(m).toMatchObject({ format: "webp", width: 1600 });
      expect(m.exif).toBeUndefined();
      expect(photoType(key)).toBe("image/webp");
    }
    expect(photoType("photos/old.jpg")).toBe("image/jpeg");
  });
  it("refuses what isn't a photo", async () => { await expect(savePhoto("x", Buffer.from("hello"))).rejects.toThrow("isn't a photo"); });
});
