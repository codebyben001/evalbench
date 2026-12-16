function assertInterval(interval) {
  if (
    !Number.isFinite(interval.start) ||
    !Number.isFinite(interval.end) ||
    interval.start >= interval.end
  ) {
    throw new RangeError("interval");
  }
}

export function overlaps(a, b) {
  assertInterval(a);
  assertInterval(b);
  return a.start <= b.end && b.start <= a.end;
}
