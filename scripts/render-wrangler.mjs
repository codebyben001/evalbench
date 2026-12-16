import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";

const nil = "00000000-0000-0000-0000-000000000000";
const idPath = new URL("../dashboard/.d1-database-id", import.meta.url);
const sourcePath = new URL("../dashboard/wrangler.jsonc", import.meta.url);
const outputPath = new URL("../dashboard/.wrangler-deploy.jsonc", import.meta.url);
const id = readFileSync(idPath, "utf8").trim();
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) || id === nil) {
  throw new Error("dashboard/.d1-database-id must be a real D1 UUID");
}
const source = readFileSync(sourcePath, "utf8");
if (!source.includes(nil))
  throw new Error("placeholder database id is missing from wrangler.jsonc");
const rendered = source.replaceAll(nil, id);
if (rendered.includes(nil)) throw new Error("placeholder database id was not fully replaced");
writeFileSync(outputPath, rendered);
process.stderr.write("wrote dashboard/.wrangler-deploy.jsonc\n");
