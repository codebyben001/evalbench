export function dedupeBy(items, key) {
  if (typeof key !== "function") throw new TypeError("key");
  const seen = new Set();
  const result = [];
  for (const item of items) {
    const id = key(item);
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(item);
  }
  return result;
}
