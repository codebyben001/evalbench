export function percent(value: number): string {
  const rounded = Math.round(value * 1000) / 10;
  return `${rounded}%`;
}

export function duration(value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)} s`;
}

export function money(value: number | null): string {
  if (value === null) return "—";
  return `$${value.toFixed(4)}`;
}

export function diffSize(added: number, removed: number): string {
  return `+${added} −${removed}`;
}

export function when(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace("T", " ").replace(".000Z", "Z");
}
