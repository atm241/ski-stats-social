/** Brand mark: a ridge line in the accent colour on a themed tile. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--color-raised)" stroke="var(--color-line-strong)" />
      <path d="M5 23 L12.5 12 L17 18 L20.5 14 L27 23" fill="none" stroke="var(--color-accent)" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
