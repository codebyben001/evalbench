export function createBucket({ capacity, refillPerSecond, now }) {
  let tokens = capacity;
  let updatedAt = now();
  return {
    tryTake(cost = 1) {
      const time = now();
      const elapsedSeconds = Math.floor((time - updatedAt) / 1000);
      tokens = tokens + elapsedSeconds * refillPerSecond;
      updatedAt = time;
      if (tokens < cost) return false;
      tokens -= cost;
      return true;
    },
  };
}
