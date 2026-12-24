"use client";

/** Asks first: deleting a day can't be undone. */
export function DeleteDayButton({ action }: { action: () => Promise<void> }) {
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!window.confirm("Delete this day, with its track, photos and comments? This can't be undone.")) e.preventDefault();
      }}
      className="text-right"
    >
      <button className="tap text-sm text-ink-faint hover:text-bad">Delete this day</button>
    </form>
  );
}
