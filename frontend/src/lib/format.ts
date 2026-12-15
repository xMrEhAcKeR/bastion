/** The backend stores UTC but SQLite drops the offset, so a bare timestamp is UTC, not local. */
function parseUtc(iso: string): Date {
  const hasOffset = /(Z|[+-]\d{2}:?\d{2})$/.test(iso);
  return new Date(hasOffset ? iso : `${iso}Z`);
}

export function formatRelativeTime(iso: string): string {
  const diff = Date.now() - parseUtc(iso).getTime();
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return parseUtc(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
