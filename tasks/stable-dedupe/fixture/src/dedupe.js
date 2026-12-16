export function dedupeBy(items, key) {
  if (typeof key !== "function") throw new TypeError("key");
  const map = new Map();
  for (const item of items) map.set(key(item), item);
  return [...map.values()];
}
