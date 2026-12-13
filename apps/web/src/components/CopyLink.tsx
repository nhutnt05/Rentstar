"use client";
import { useState } from "react";

/** Copies the current page URL (shareable receipt / landlord page). */
export function CopyLink({ label = "Copy link to this receipt" }: { label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={() => {
        void navigator.clipboard.writeText(window.location.href).then(() => {
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        });
      }}
      className="rounded-full border border-navy-600 px-4 py-2 text-slate-100 hover:border-gold-400"
    >
      {done ? "Link copied" : label}
    </button>
  );
}
