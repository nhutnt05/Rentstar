"use client";
import { useState } from "react";
import { useLang } from "@/lib/lang";

/** Copies the current page URL (shareable receipt / rent record / landlord page). */
export function CopyLink({ k = "copy.receipt" }: { k?: "copy.receipt" | "copy.record" | "copy.page" }) {
  const { t } = useLang();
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
      {done ? t("copy.done") : t(k)}
    </button>
  );
}
