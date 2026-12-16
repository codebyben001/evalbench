export async function retry(fn, options = {}) {
  const attempts = options.attempts ?? 3;
  if (!Number.isInteger(attempts) || attempts < 1) throw new RangeError("attempts");
  const baseMs = options.baseMs ?? 100;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const shouldRetry = options.shouldRetry ?? (() => true);
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await fn({ attempt });
    } catch (error) {
      lastError = error;
      const more = attempt < attempts - 1;
      if (!more || !shouldRetry(error, attempt)) throw error;
      await sleep(baseMs * 2 ** attempt);
    }
  }
  throw lastError;
}
