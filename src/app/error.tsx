"use client";
import { RotateCcw } from "lucide-react";
import { Moment } from "@/client/ui";
/** If a screen breaks, saved reports are untouched, so say so and offer a way back. */
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <Moment split title="Something went wrong" sub="Your work is saved on this phone." icon={RotateCcw} hue="orange" foot={<button className="btn pill" onClick={() => { location.hash = "#/"; reset(); }}>Go to Home</button>} />;
}
