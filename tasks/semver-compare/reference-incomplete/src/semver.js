function triple(version) {
  if (typeof version !== "string") throw new TypeError("version");
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)/.exec(version);
  if (!match || match[1] === undefined || match[2] === undefined || match[3] === undefined) {
    throw new TypeError("version");
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function compareSemver(left, right) {
  const a = triple(left);
  const b = triple(right);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return Math.sign(a[index] - b[index]);
  }
  const aPre = left.includes("-");
  const bPre = right.includes("-");
  if (aPre && !bPre) return 1;
  if (!aPre && bPre) return -1;
  return 0;
}
