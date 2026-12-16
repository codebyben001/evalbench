import { readFileSync } from "node:fs";
import process from "node:process";

const nil = "00000000-0000-0000-0000-000000000000";
const mode = process.argv[2];
const text = readFileSync(0, "utf8");

if (mode === "list") {
  const parsed = JSON.parse(text);
  const rows = Array.isArray(parsed) ? parsed : [];
  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    if (row.name === "evalbench" && typeof row.uuid === "string" && row.uuid !== nil) {
      process.stdout.write(row.uuid);
      process.exit(0);
    }
  }
  process.exit(0);
}

const ids = text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
const id = ids.find((value) => value.toLowerCase() !== nil);
if (id) process.stdout.write(id);
