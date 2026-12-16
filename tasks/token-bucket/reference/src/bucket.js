export function createBucket({ capacity, refillPerSecond, now }) {
  if (!Number.isFinite(capacity) || capacity <= 0) throw new RangeError("capacity");
  if (!Number.isFinite(refillPerSecond) || refillPerSecond < 0)
    throw new RangeError("refillPerSecond");
  let tokens = capacity;
  let updatedAt = now();
  return {
    tryTake(cost = 1) {
      if (!Number.isFinite(cost) || cost <= 0) throw new RangeError("cost");
      const time = now();
      const elapsed = Math.max(0, time - updatedAt) / 1000;
      tokens = Math.min(capacity, tokens + elapsed * refillPerSecond);
      updatedAt = time;
      if (cost > capacity || tokens < cost) return false;
      tokens -= cost;
      return true;
    },
  };
}
