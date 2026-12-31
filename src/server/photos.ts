import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { AwsClient } from "aws4fetch";
import sharp from "sharp";
import { Oops } from "./db";

const { SPACES_ENDPOINT, SPACES_BUCKET, SPACES_KEY, SPACES_SECRET } = process.env;
const aws = SPACES_ENDPOINT && SPACES_BUCKET && SPACES_KEY && SPACES_SECRET ? new AwsClient({ accessKeyId: SPACES_KEY, secretAccessKey: SPACES_SECRET, service: "s3" }) : null;
const url = (key: string) => `${SPACES_ENDPOINT!.replace(/\/$/, "")}/${SPACES_BUCKET}/${key}`;
const file = (key: string) => path.join(/*turbopackIgnore: true*/ process.env.PHOTO_DIR || "./data/photos", path.basename(key));

/** Re-encodes the picture, which also drops its location and other hidden data. */
export async function savePhoto(obligationId: string, bytes: Buffer) {
  const jpeg = await sharp(bytes, { limitInputPixels: 60_000_000 }).rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer()
    .catch(() => { throw new Oops(400, "That file isn't a photo we can read. Try another."); });
  const key = `photos/${obligationId}-${Date.now()}.jpg`;
  if (aws) {
    const res = await aws.fetch(url(key), { method: "PUT", body: new Uint8Array(jpeg), headers: { "Content-Type": "image/jpeg" } });
    if (!res.ok) throw new Error(`photo storage answered ${res.status}`);
  } else {
    await mkdir(path.dirname(file(key)), { recursive: true });
    await writeFile(file(key), jpeg);
  }
  return key;
}
export async function readPhoto(key: string): Promise<Uint8Array<ArrayBuffer>> {
  if (!aws) return new Uint8Array(await readFile(file(key)));
  const res = await aws.fetch(url(key));
  if (!res.ok) throw new Oops(404, "The photo couldn't be found.");
  return new Uint8Array(await res.arrayBuffer());
}
