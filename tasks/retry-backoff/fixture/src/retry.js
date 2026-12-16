export async function retry(fn, options = {}) {
  const attempts = options.attempts ?? 3;
  const sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let lastError;
  for (let attempt = 0; attempt <= attempts; attempt += 1) {
    try {
      return await fn({ attempt });
    } catch (error) {
      lastError = error;
      await sleep(0);
    }
  }
  throw lastError;
}
