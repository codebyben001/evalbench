import { readFileSync } from "node:fs";
import process from "node:process";

const nil = "00000000-0000-0000-0000-000000000000";
const previewDatabaseId = "071e8735-bec3-4177-ba18-1a698db64220";
const source = new URL("../dashboard/wrangler.jsonc", import.meta.url);
const text = readFileSync(source, "utf8");
const ids = [...text.matchAll(/"database_id"\s*:\s*"([^"]+)"/g)].map((match) => match[1]);
if (ids.length !== 2 || ids[0] !== nil || ids[1] !== previewDatabaseId) {
  process.stderr.write(
    "dashboard/wrangler.jsonc must keep the top-level database_id as the nil UUID and the preview environment on the existing evalbench database.\n",
  );
  process.exit(1);
}
const allowed = new Set([nil, previewDatabaseId]);
const uuids = text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
if (uuids.some((id) => !allowed.has(id.toLowerCase()))) {
  process.stderr.write("dashboard/wrangler.jsonc contains an unexpected UUID.\n");
  process.exit(1);
}
