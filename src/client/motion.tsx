"use client";
import { AnimatePresence, usePresence } from "motion/react";
import type { ReactNode } from "react";

export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
/** Lets a sheet inside it leave with a movement instead of vanishing. */
export const Leaving = ({ children }: { children: ReactNode }) => <AnimatePresence>{children}</AnimatePresence>;
export { usePresence };
