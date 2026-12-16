function parse(version) {
  if (typeof version !== "string" || version.length === 0 || version.length > 64) {
    throw new TypeError("version");
  }
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?$/.exec(version);
  if (!match) throw new TypeError("version");
  const pre = match[4] ? match[4].split(".") : [];
  if (pre.some((part) => part.length === 0 || !/^[0-9A-Za-z-]+$/.test(part))) {
    throw new TypeError("version");
  }
  return { parts: [Number(match[1]), Number(match[2]), Number(match[3])], pre };
}

function comparePre(left, right) {
  if (left.length === 0 && right.length === 0) return 0;
  if (left.length === 0) return 1;
  if (right.length === 0) return -1;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    const aNum = /^\d+$/.test(a);
    const bNum = /^\d+$/.test(b);
    if (aNum && bNum) {
      const delta = Number(a) - Number(b);
      if (delta !== 0) return Math.sign(delta);
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1;
    } else if (a !== b) {
      return a < b ? -1 : 1;
    }
  }
  return 0;
}

export function compareSemver(left, right) {
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < 3; index += 1) {
    const delta = a.parts[index] - b.parts[index];
    if (delta !== 0) return Math.sign(delta);
  }
  return comparePre(a.pre, b.pre);
}
