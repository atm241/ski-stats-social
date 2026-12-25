import { LOGO } from "@/lib/brand";

/** Brand mark: helmet in the text colour, goggles in the accent colour. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="4 1.5 97 97" className={className} aria-hidden>
      <path d={LOGO.helmet} fill="var(--color-ink)" />
      <path d={LOGO.goggles} fill="var(--color-accent)" />
    </svg>
  );
}
