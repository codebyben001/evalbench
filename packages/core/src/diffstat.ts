import { LIMITS } from "./limits.js";

export type DiffStat = {
  filesChanged: number;
  linesAdded: number;
  linesRemoved: number;
  binaryFiles: number;
};

export function parseNumstat(text: string): DiffStat {
  let filesChanged = 0;
  let linesAdded = 0;
  let linesRemoved = 0;
  let binaryFiles = 0;
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const parts = line.split("\t");
    if (parts.length < 3) {
      throw new Error(`unreadable numstat line: ${line.slice(0, 80)}`);
    }
    filesChanged += 1;
    const added = parts[0];
    const removed = parts[1];
    if (added === "-" || removed === "-") {
      binaryFiles += 1;
      continue;
    }
    if (!/^\d+$/.test(added ?? "") || !/^\d+$/.test(removed ?? "")) {
      throw new Error(`unreadable numstat counts: ${line.slice(0, 80)}`);
    }
    linesAdded += Number(added);
    linesRemoved += Number(removed);
  }
  return { filesChanged, linesAdded, linesRemoved, binaryFiles };
}

export function truncatePatch(patch: string): { patch: string; patchTruncated: boolean } {
  if (patch.length <= LIMITS.maxPatchChars) {
    return { patch, patchTruncated: false };
  }
  return { patch: patch.slice(0, LIMITS.maxPatchChars), patchTruncated: true };
}
