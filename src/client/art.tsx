"use client";
import { Check } from "lucide-react";
import { Avatar } from "./avatars";

const STUB = "M26 12H48a36 36 0 0 1 0 72H26a6 6 0 0 1-6-6a6 6 0 0 0 0-12V54a6 6 0 0 0 0-12V30a6 6 0 0 0 0-12a6 6 0 0 1 6-6Z", TICK = "M38 49 47 58 66 37";
const Stub = () => <path d={STUB} fill="var(--color-primary)" />;
const Ticked = ({ className }: { className?: string }) => <path className={className} d={TICK} pathLength={1} stroke="#fff" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />;
const BOX = "16 12 72 72";
/** Docket's mark: a letter D torn off a pad, with a tick. */
export const Mark = ({ size = 32 }: { size?: number }) => <svg aria-hidden width={size} height={size} viewBox={BOX} fill="none" className="shrink-0"><Stub /><Ticked /></svg>;

/** Print: the slip feeds out of a slot, hole by hole, then ticks itself. Plays once. */
export const MarkPrint = ({ size = 32 }: { size?: number }) => (
  <svg aria-hidden width={size} height={size} viewBox={BOX} fill="none" className="shrink-0 overflow-visible">
    <svg x="16" y="12" width="72" height="72" viewBox={BOX}><g className="print-slip"><Stub /></g></svg>
    <path className="print-slot" d="M17 11H87" stroke="var(--color-ink)" strokeWidth="5" strokeLinecap="round" /><Ticked className="print-tick" />
  </svg>
);

// What a docket holds, page by page: names, people, the day, the offering.
const PAGES = [
  ["#ff7a3d", "M38 36h12M38 48h24M38 60h18"],
  ["#ff9b69", "M43 38a7 7 0 1 0 14 0a7 7 0 1 0-14 0M36 64a14 12 0 0 1 28 0"],
  ["#ffbc98", "M36 36h28v26H36ZM36 45h28M44 31v6M56 31v6"],
  ["#ffdcc9", "M36 48a14 14 0 1 0 28 0a14 14 0 1 0-28 0M50 41v14"],
];
/** Flip: the pad's pages turn to the left one by one, then snap back fast, and the mark lands on top. Starts on the mark too, so it can play again. */
export const MarkFlip = ({ size = 84 }: { size?: number }) => {
  const last = PAGES.length;
  // Each page lies a hair above the next, so the pile is in the right order on both sides.
  const page = (i: number, children: React.ReactNode) => <svg key={i} viewBox={BOX} fill="none" className="flip-page absolute inset-0 size-full" style={{ "--z": `${(last - i + 1) * 0.4}px`, animationDelay: `${120 + i * 170}ms, ${1560 + (last - i) * 50}ms` } as React.CSSProperties}>{children}</svg>;
  return (
    <span aria-hidden className="flip-pad relative block shrink-0" style={{ width: size, height: size, perspective: size * 6 }}>
      <svg viewBox={BOX} fill="none" className="absolute inset-0 size-full"><Stub /></svg>
      {PAGES.map(([fill, d], k) => page(k + 1, <><path d={STUB} fill={fill} /><path d={d} stroke="var(--color-ink)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></>))}
      {page(0, <><Stub /><Ticked /></>)}
    </span>
  );
};
/** How long the flip takes, there and back. */
export const FLIP_MS = 2150;

/** Tear, for waiting: it ticks, tears off, and a fresh slip is underneath. */
export const MarkWait = ({ size = 32 }: { size?: number }) => (
  <svg aria-hidden width={size} height={size} viewBox={BOX} fill="none" className="mark-wait shrink-0 overflow-visible"><Stub /><path className="mark-pad" d={STUB} fill="#ffdcc9" /><g className="mark-slip"><Stub /><Ticked className="mark-tick" /></g></svg>
);

/** The mark with the name. The letters are Bricolage Grotesque Bold, kept as shapes so no font is loaded. */
export const Logo = ({ height = 34, className = "" }: { height?: number; className?: string }) => (
  <svg role="img" aria-label="Docket" height={height} width={(height * 425) / 72} viewBox="18 12 425 72" className={`shrink-0 ${className}`}><Stub /><path d={TICK} fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" /><path transform="translate(102 7)" fill="currentColor" d="M14.2 76V64.3H33.4Q39 64.3 42.7 61.8Q46.4 59.4 48.3 54.7Q50.2 50 50.2 43.2Q50.2 37.6 49 33.5Q47.8 29.5 45.5 26.9Q43.1 24.3 39.5 23Q36 21.7 31.2 21.7H14.2V10H30.7Q42.7 10 50.3 13.9Q57.9 17.8 61.5 25Q65.1 32.3 65.1 42.4Q65.1 50 63.3 55.6Q61.5 61.2 58.5 65.1Q55.4 69 51.4 71.4Q47.4 73.8 42.9 74.9Q38.4 76 33.8 76ZM7.3 76V10H21.7V76ZM96.9 77.4Q89 77.4 83 74.2Q77 71.1 73.6 64.9Q70.2 58.8 70.2 49.6Q70.2 40.4 73.7 34.3Q77.1 28.2 83.2 25.1Q89.2 22.1 96.9 22.1Q104.8 22.1 110.9 25.2Q116.9 28.3 120.4 34.5Q123.8 40.6 123.8 49.8Q123.8 59.1 120.2 65.2Q116.7 71.4 110.7 74.4Q104.6 77.4 96.9 77.4ZM97.4 66.7Q101.3 66.7 104 64.9Q106.6 63.1 108 59.5Q109.3 55.8 109.3 50.6Q109.3 45.1 107.9 41.2Q106.4 37.4 103.6 35.3Q100.8 33.3 96.5 33.3Q92.8 33.3 90.1 35Q87.4 36.8 86 40.4Q84.6 44.1 84.6 49.4Q84.6 57.9 88 62.3Q91.4 66.7 97.4 66.7ZM154.8 77.4Q148 77.4 142.9 75.4Q137.8 73.4 134.4 69.8Q131 66.2 129.3 61.2Q127.6 56.3 127.6 50.4Q127.6 44.2 129.3 39Q131.1 33.9 134.5 30.1Q137.9 26.3 142.9 24.2Q147.9 22.1 154.3 22.1Q160.7 22.1 165.5 24.2Q170.2 26.3 173.2 30Q176.1 33.8 177.2 38.9L163.9 43.2Q163.6 40.1 162.2 37.8Q160.9 35.6 158.7 34.4Q156.4 33.3 153.6 33.3Q150.7 33.3 148.6 34.4Q146.5 35.6 145.1 37.8Q143.6 39.9 142.9 43Q142.1 46 142.1 49.8Q142.1 55.2 143.6 59Q145 62.7 147.9 64.7Q150.7 66.6 154.9 66.6Q158.9 66.6 161.3 65Q163.7 63.5 164.9 61Q166 58.6 166.3 56L178.9 58.8Q178.4 62.7 176.8 66.1Q175.1 69.5 172.1 72Q169.1 74.5 164.9 76Q160.6 77.4 154.8 77.4ZM183.6 76V4.5H197.8V44.2Q200.9 42.1 203.8 39.6Q206.6 37.2 208.9 34.5Q211.3 31.8 213.2 29Q215 26.2 216.3 23.5H232.8Q231.3 27.3 228.9 31.1Q226.4 35 223.1 38.2Q219.7 41.5 215.3 43.8Q210.9 46.1 205.6 46.9V48.6Q212.3 47.4 216.7 48.8Q221.1 50.2 223.9 53.2Q226.8 56.3 228.5 60.2Q230.2 64.2 231.6 68.2L233.9 76H218.2L216.9 71.1Q215.5 66.2 213.8 62.5Q212.1 58.8 209.3 56.8Q206.6 54.7 201.8 54.7H197.8V76ZM263.6 77.4Q257.1 77.4 252.1 75.6Q247 73.8 243.5 70.4Q240 67 238.1 62Q236.3 57 236.3 50.7Q236.3 44.5 238 39.2Q239.8 34 243.2 30.1Q246.6 26.3 251.5 24.2Q256.4 22.1 262.6 22.1Q268.6 22.1 273.3 24Q278 26 281.1 29.9Q284.3 33.8 285.8 39.4Q287.2 45.1 286.8 52.4L245.6 52.8V44.9L278.5 44.6L273.4 48.6Q274.1 43.3 272.7 39.9Q271.3 36.5 268.6 34.9Q266 33.3 262.8 33.3Q259 33.3 256.1 35.3Q253.2 37.3 251.6 41.1Q250 45 250 50.4Q250 58.9 253.8 62.9Q257.5 66.9 263.6 66.9Q266.4 66.9 268.4 66.2Q270.3 65.4 271.6 64.2Q272.8 63 273.6 61.5Q274.3 60 274.8 58.5L287.3 61.2Q286.4 64.9 284.6 67.8Q282.9 70.8 280 72.9Q277.1 75.1 273.1 76.2Q269 77.4 263.6 77.4ZM313.3 77.2Q304.5 77.2 300.4 72.6Q296.2 67.9 296.2 57.7V34.8H288.6L288.8 23.5H294.1Q297.2 23.5 298.7 22.6Q300.2 21.7 300.5 19.3L301.8 11.8H310V23.5H323.3V35.2H310V57.1Q310 60.7 311.7 62.3Q313.4 63.9 316.9 63.9Q318.8 63.9 320.6 63.5Q322.3 63.1 323.6 62.2V75.6Q320.5 76.6 317.9 76.9Q315.3 77.2 313.3 77.2Z" /></svg>
);

// Rows of a report sheet, top to bottom: 1 is ticked.
const ROWS = ["111011", "110111", "101110", "111101", "011111", "110110", "111011"], WIDE = [92, 66, 104, 76, 88, 58];
// Down the left edge, the holes where it was torn off the pad.
const SHEET = `M0 0H188a22 22 0 0 1 22 22V275a22 22 0 0 1-22 22H0${[270, 232, 194, 156, 118, 80, 42].map((y) => `V${y + 8}a8 8 0 0 0 0-16`).join("")}V0Z`;
/** One A4 report (210 by 297). `tick`: when its ticks start to appear, for the one in front. */
function A4({ fill, ink, n, tick }: { fill: string; ink: string; n: number; tick?: number }) {
  return <>
    <path d={SHEET} fill={fill} /><rect x="34" y="28" width="82" height="13" rx="6.5" fill={ink} /><rect x="34" y="50" width="48" height="8" rx="4" fill={ink} opacity="0.5" />
    {[...(tick === undefined ? ROWS[n % 7] : "110111")].map((on, j) => { const y = 90 + j * 34; return <g key={j}>
      {on === "1" ? <g className={tick === undefined ? undefined : "tk"} style={tick === undefined ? undefined : { animationDelay: `${tick + j * 90}ms` }}><circle cx="46" cy={y} r="12" fill={ink} /><path d={`M40.6 ${y + 0.6}l3.9 4.1 7.2-8.4`} fill="none" stroke={fill} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" /></g> : <circle cx="46" cy={y} r="10.6" fill="none" stroke={ink} strokeWidth="2.8" />}
      <rect x="70" y={y - 5} width={WIDE[(j + n) % 6]} height="10" rx="5" fill={ink} /></g>; })}
  </>;
}
// Each place the sheets are shown: its size, the sheet's height, where the front one starts, how many on each side, how far apart, the lean, and the drop.
const FANS = { low: [390, 232, 196, 12, 2, 106, 6, 7], tall: [390, 290, 244, 14, 2, 124, 6, 8], open: [390, 380, 352, 46, 1, 150, 6, 10], card: [320, 140, 150, 14, 2, 82, 6, 5], side: [620, 480, 424, 78, 2, 204, 6, 8], wide: [1440, 430, 404, 36, 3, 262, 4, 6] } as const;
/** Report sheets, dealt one at a time from the back to the front. The last one is then ticked. Their size follows the height only, so a wide screen shows more of the fan and never crops the tops. */
export function Sheets({ at = "tall", className = "" }: { at?: keyof typeof FANS; className?: string }) {
  const [w, h, tall, top, side, gap, lean, drop] = FANS[at], k = tall / 297;
  const all = Array.from({ length: side + 1 }, (_, i) => side - i).flatMap((r) => (r ? [-r, r] : [0]));
  return (
    <div aria-hidden className={`flex w-full shrink-0 justify-center [clip-path:inset(-100vh_-100vw_0)] ${className}`} style={{ height: h }}>
    <svg viewBox={`0 0 ${w} ${h}`} className="block h-full shrink-0 overflow-visible" style={{ aspectRatio: `${w} / ${h}`, "--k": k } as React.CSSProperties}>
      {all.map((i, n) => { const r = Math.abs(i), [fill, ink] = !r ? ["#ff5406", "#fff"] : r % 2 ? ["#ffb48d", "#5c2000"] : ["#ffe3d5", "#a84a1a"];
        return <g key={i} className="deal" style={{ animationDelay: `${n * 150}ms` }}><g transform={`translate(${w / 2 + i * gap} ${top + tall + drop * r * r}) rotate(${i * lean}) scale(${k.toFixed(4)}) translate(-105 -297)`}><A4 fill={fill} ink={ink} n={n} tick={r ? undefined : (all.length - 1) * 150 + 380} /></g></g>; })}
    </svg>
    </div>
  );
}

/** Up to eight people of the cell gather round the tick. */
export function Gather({ names, size = 280 }: { names: string[]; size?: number }) {
  const r = size / 2 - 26, all = names.slice(0, 8);
  return (
    <span aria-hidden className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0"><circle className="ringin" cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#d9d1d1" strokeWidth="2" /></svg>
      {all.map((name, i) => { const a = (i / all.length) * 2 * Math.PI - Math.PI / 2; return <span key={name + i} className="gather absolute rounded-full shadow-[0_0_0_4px_#fff]" style={{ left: size / 2 + r * Math.cos(a) - 24, top: size / 2 + r * Math.sin(a) - 24, animationDelay: `${260 + i * 55}ms` }}><Avatar name={name} size={48} /></span>; })}
      <span className="pop draw grid size-[116px] place-items-center rounded-full bg-primary"><Check size={60} color="#fff" strokeWidth={2.75} /></span>
    </span>
  );
}
