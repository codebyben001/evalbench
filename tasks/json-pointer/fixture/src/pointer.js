export function getPointer(document, pointer) {
  if (typeof pointer !== "string" || !pointer.startsWith("/")) throw new TypeError("pointer");
  let current = document;
  for (const token of pointer.split("/").slice(1)) {
    if (current == null || typeof current !== "object") return undefined;
    current = current[token];
  }
  return current;
}
