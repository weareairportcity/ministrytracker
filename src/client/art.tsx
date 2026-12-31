"use client";
import { Check } from "lucide-react";
import { Avatar } from "./avatars";

/** The app's own mark: a tick that is also a person with raised hands. */
export const Mark = ({ size = 32, still }: { size?: number; still?: boolean }) => (
  <span aria-hidden className="grid shrink-0 place-items-center rounded-full bg-primary" style={{ width: size, height: size }}>
    <svg width={size * 0.68} height={size * 0.68} viewBox="0 0 24 24" fill="none"><path className={still ? undefined : "mark-line"} d="M4.5 11.5 10.5 19 19.8 7.8" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /><circle className={still ? undefined : "mark-head"} cx="10.7" cy="7.2" r="2.9" fill="#fff" /></svg>
  </span>
);

/** The church's logo, with its name underneath unless there is no room. */
export const ChurchLogo = ({ width = 145, name = true, left }: { width?: number; name?: boolean; left?: boolean }) => (
  <div className={`flex flex-col gap-2.5 ${left ? "items-start" : "items-center"}`}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/church.png" alt={name ? "" : "The Airport City Church"} width={width} height={Math.round((width * 271) / 900)} className="church" style={{ width, height: "auto" }} />
    {name && <p className="text-[14px] leading-[1.4] font-medium text-note">The Airport City Church</p>}
  </div>
);

// From the back row (pale) to the front row (strong), so rows never melt into each other.
const TONES = [["#d3e2f8", "#cdebea"], ["#a9c6f5", "#a4e2db"], ["#7ba5ef", "#6dd5ca"], ["#4a80e8", "#2ec4b6"], ["#1f5bd8", "#184bb4"]];
/** Rows of people at church, ticked as they are marked. It fills the width it is given and keeps its feet on the ground. */
export function Crowd({ rows = 3, width = 390, height = rows > 2 ? 290 : 232, size = 80, className = "" }: { rows?: number; width?: number; height?: number; size?: number; className?: string }) {
  const top = 34, gap = (height - top) / rows;
  let n = 0;
  return (
    <svg aria-hidden viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMax slice" className={`block w-full ${className}`} style={{ height }}>
      {Array.from({ length: rows }, (_, k) => {
        const tone = TONES[Math.max(0, TONES.length - rows + k)], z = size * (0.8 + (0.2 * (k + 1)) / rows), y = top + k * gap, off = k % 2 ? 0 : z / 2, w = z * 0.43;
        const people = Array.from({ length: Math.ceil((width + z + off) / z) }, (_, i) => ({ i, x: i * z - off }));
        return (
          <g key={k} className="rise" style={{ animationDelay: `${k * 70}ms` }}>
            {people.map(({ i, x }) => <g key={i} fill={tone[(i * 2 + k * 3) % 5 < 3 ? 0 : 1]}><circle cx={x + z / 2} cy={y} r={z * 0.2} /><path d={`M${x + z / 2 - w} ${height + 4}V${y + z * 0.66}a${w} ${w} 0 0 1 ${2 * w} 0V${height + 4}Z`} /></g>)}
            {k >= rows - 3 && people.filter(({ i, x }) => (i * 3 + k) % 4 && x > -z * 0.2 && x + z * 0.8 < width && y + z * 0.74 < height - (rows < 4 ? 48 : 0)).map(({ i, x }) => {
              const q = z * 0.15, cx = x + z / 2, cy = y + z * 0.56;
              return <g key={i} className="tk" style={{ animationDelay: `${500 + ((n++ * 7) % 11) * 90}ms` }}><circle cx={cx} cy={cy} r={q} fill="#fff" /><path d={`M${cx - q * 0.45} ${cy + q * 0.05}l${q * 0.32} ${q * 0.34} ${q * 0.6} ${-q * 0.7}`} fill="none" stroke="#1f5bd8" strokeWidth={q * 0.27} strokeLinecap="round" strokeLinejoin="round" /></g>;
            })}
          </g>
        );
      })}
    </svg>
  );
}

/** Up to eight people of the cell gather round the tick. */
export function Gather({ names, size = 280 }: { names: string[]; size?: number }) {
  const r = size / 2 - 26, all = names.slice(0, 8);
  return (
    <span aria-hidden className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0"><circle className="ringin" cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#cfd9df" strokeWidth="2" /></svg>
      {all.map((name, i) => { const a = (i / all.length) * 2 * Math.PI - Math.PI / 2; return <span key={name + i} className="gather absolute rounded-full shadow-[0_0_0_4px_#fff]" style={{ left: size / 2 + r * Math.cos(a) - 24, top: size / 2 + r * Math.sin(a) - 24, animationDelay: `${260 + i * 55}ms` }}><Avatar name={name} size={48} /></span>; })}
      <span className="pop draw grid size-[116px] place-items-center rounded-full bg-primary"><Check size={60} color="#fff" strokeWidth={2.75} /></span>
    </span>
  );
}
