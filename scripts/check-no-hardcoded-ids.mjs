import { readFileSync } from "node:fs";
import process from "node:process";

const nil = "00000000-0000-0000-0000-000000000000";
const source = new URL("../dashboard/wrangler.jsonc", import.meta.url);
const text = readFileSync(source, "utf8");
const match = text.match(/"database_id"\s*:\s*"([^"]+)"/);
if (!match || match[1] !== nil) {
  process.stderr.write(
    "dashboard/wrangler.jsonc database_id must stay the nil UUID. Real ids belong in the untracked deploy config.\n",
  );
  process.exit(1);
}
const uuids = text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
if (uuids.some((id) => id.toLowerCase() !== nil)) {
  process.stderr.write("dashboard/wrangler.jsonc contains a non-placeholder UUID.\n");
  process.exit(1);
}
