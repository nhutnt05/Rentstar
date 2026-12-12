export function StarMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path d="M16 3l3.8 7.9 8.7 1.2-6.3 6 1.5 8.6L16 22.6l-7.7 4.1 1.5-8.6-6.3-6 8.7-1.2z" fill="currentColor" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2 text-lg font-semibold tracking-tight text-white">
      <StarMark className="h-7 w-7 text-gold-400" />
      <span>
        Rent<span className="text-gold-400">star</span>
      </span>
    </span>
  );
}
