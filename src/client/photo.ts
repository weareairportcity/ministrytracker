import { defaultOptions } from "@jsquash/webp/meta.js";

const MAX_SIDE = 1600, MAX_BYTES = 300_000;
// The longest side and the quality, tried in turn until the photo is small enough.
const TRIES = [[MAX_SIDE, 80], [MAX_SIDE, 65], [1280, 65], [1280, 50], [1024, 45]] as const;

type Encoder = { encode(data: Uint8ClampedArray, w: number, h: number, o: typeof defaultOptions): Uint8Array | null };
let encoder: Promise<Encoder> | null = null;
const load = () => (encoder ??= import("@jsquash/webp/codec/enc/webp_enc.js").then((m) => (m.default as unknown as (o: object) => Promise<Encoder>)({ noInitialRun: true })).catch((e) => { encoder = null; throw e; }));
const draw = (c: HTMLCanvasElement, type: string, quality: number) => new Promise<Blob | null>((r) => c.toBlob(r, type, quality / 100));
let own: Promise<boolean> | null = null;
/** Safari can't make WebP by itself: it hands back a PNG without a word. */
const makesWebp = () => (own ??= draw(Object.assign(document.createElement("canvas"), { width: 1, height: 1 }), "image/webp", 50).then((b) => b?.type === "image/webp"));
/** Fetches the converter while there is signal, on phones that need it. */
export const readyPhotos = () => void makesWebp().then((yes) => (yes ? null : load())).catch(() => {});

async function webp(c: HTMLCanvasElement, quality: number) {
  if (await makesWebp()) return (await draw(c, "image/webp", quality))!.arrayBuffer();
  const { data } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
  const out = (await load()).encode(data, c.width, c.height, { ...defaultOptions, quality });
  if (!out) throw new Error("no picture");
  return new Uint8Array(out).buffer;
}

/** Turns any photo into a small WebP on the phone, so it sends on a weak signal. It also loses its location. */
export async function shrink(file: File): Promise<ArrayBuffer> {
  const img = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => { throw new Error("This phone can't open that photo. Choose another or take a new one."); });
  let make = webp, best: ArrayBuffer | null = null;
  for (const [side, quality] of TRIES) {
    const k = Math.min(1, side / Math.max(img.width, img.height)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    // No converter and no signal to fetch it: a small JPEG, which the server turns into WebP.
    best = await make(c, quality).catch(() => { make = async (d, q) => (await draw(d, "image/jpeg", q))!.arrayBuffer(); return make(c, quality); });
    if (best.byteLength <= MAX_BYTES) break;
  }
  img.close();
  return best!;
}
/** What the bytes are: photos saved on a phone before this version are JPEG. */
export const typeOf = (b: ArrayBuffer) => (String.fromCharCode(...new Uint8Array(b.slice(8, 12))) === "WEBP" ? "image/webp" : "image/jpeg");
