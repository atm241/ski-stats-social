import { LOGO } from "@/lib/brand";

/** Brand mark on a themed tile: helmet in the accent colour, goggles in the text colour. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--color-raised)" stroke="var(--color-line-strong)" />
      <g transform="translate(3 3.4) scale(0.26)" strokeWidth={LOGO.stroke} strokeLinejoin="round">
        <path d={LOGO.helmet} fill="var(--color-accent)" stroke="var(--color-accent)" />
        <path d={LOGO.goggles} fill="var(--color-ink)" stroke="var(--color-ink)" />
      </g>
    </svg>
  );
}
