const UNITS = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1_000, ms: 1 };

export function parseDuration(input) {
  if (typeof input !== "string" || input.length === 0 || input.length > 64) {
    throw new TypeError("duration");
  }
  const pattern = /(\d+)(ms|d|h|m|s)/y;
  let total = 0;
  let cursor = 0;
  while (cursor < input.length) {
    pattern.lastIndex = cursor;
    const match = pattern.exec(input);
    if (!match || match.index !== cursor) throw new TypeError("duration");
    const amount = Number(match[1]);
    const unit = match[2];
    if (amount > 10_000_000 || unit === undefined) throw new RangeError("duration");
    total += amount * UNITS[unit];
    if (!Number.isSafeInteger(total)) throw new RangeError("duration");
    cursor = pattern.lastIndex;
  }
  return total;
}
