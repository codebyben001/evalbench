function unescapeToken(token) {
  return token.replaceAll("~1", "/").replaceAll("~0", "~");
}

export function getPointer(document, pointer) {
  if (pointer === "") return document;
  if (typeof pointer !== "string" || !pointer.startsWith("/")) throw new TypeError("pointer");
  const tokens = pointer.split("/").slice(1).map(unescapeToken);
  let current = document;
  for (const token of tokens) {
    if (current == null || typeof current !== "object") return undefined;
    if (Array.isArray(current)) {
      if (!/^(0|[1-9]\d*)$/.test(token)) return undefined;
      current = current[Number(token)];
    } else {
      current = current[token];
    }
  }
  return current;
}
