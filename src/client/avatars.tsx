"use client";
import { Avatar as Dice, Style } from "@dicebear/core";
import glass from "@dicebear/styles/glass.json";

/**
 * A soft coloured disc with a person's initials, drawn on the phone from their name, so nothing
 * leaves the app and it works with no signal. DiceBear's "glass" style (CC0), as in Crescendo.
 */
const HUES = ["c81e1e", "0f8c82", "c95f10", "6d5ce8", "3f5b73", "2f8a44", "2a7fc0"];
export const initials = (name: string) => { const w = name.trim().split(/\s+/); return ((w[0]?.[0] ?? "") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase().replace(/[<&>"']/g, ""); };
const hue = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return HUES[h % HUES.length]; };

let style: Style | undefined;
const made = new Map<string, string>();
function uri(name: string) {
  let u = made.get(name);
  if (!u) {
    style ??= new Style(glass as unknown as ConstructorParameters<typeof Style>[0]);
    // A light veil keeps the white letters readable where the light falls.
    const top = `<rect width="100" height="100" fill="#1b1212" fill-opacity="0.15"/><text x="50" y="50" dy="0.35em" text-anchor="middle" fill="#fff" font-weight="600" font-size="38" font-family="Manrope, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif">${initials(name)}</text></svg>`;
    u = `data:image/svg+xml;utf8,${encodeURIComponent(new Dice(style, { seed: name, backgroundColor: [hue(name)] }).toString().replace(/<\/svg>\s*$/, top))}`;
    made.set(name, u);
  }
  return u;
}
// eslint-disable-next-line @next/next/no-img-element
export const Avatar = ({ name, size = 40, className = "" }: { name: string; size?: number; className?: string }) => <img src={uri(name)} alt="" width={size} height={size} draggable={false} decoding="async" className={`shrink-0 rounded-full ${className}`} style={{ width: size, height: size }} />;
