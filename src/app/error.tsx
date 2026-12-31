"use client";
/** If a screen breaks, saved reports are untouched, so say so and offer a way back. */
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-start justify-center gap-4 px-4">
      <h1>This screen stopped working</h1>
      <p className="text-muted">Anything saved on this phone is still here.</p>
      <button className="btn btn-main" onClick={() => { location.hash = "#/"; reset(); }}>Go to the start</button>
    </main>
  );
}
