import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Immutable inputs for the held production release. The offline comparison is
// not an account, database, migration-ledger or deployment authorization check.
const reviewed = new Map([
  ["dashboard/wrangler.jsonc", "09484b11139c80dbb0e9a55b679cc718873bd7743903d8b5165d2fe57a5f8e16"],
  ["pnpm-lock.yaml", "568d166155e86b745404f89d83d45eea743569080dbeaafe77dd8bb51f023b0d"],
  [
    "dashboard/migrations/0001_init.sql",
    "ee67452cb07c063c7d4eab6220e051f91055a1ff47779edf17d67c92a5d14345",
  ],
  [
    "dashboard/migrations/0002_sample.sql",
    "57f91c2688dc58a6723531599b9e322baad14e5b5d6ba2a8226dab7ba21bf66c",
  ],
]);

function directory(path) {
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.isSymbolicLink() || realpathSync(path) !== path) {
    throw new Error("release inputs must be in real checkout directories");
  }
}

function fileHash(path) {
  const descriptor = openSync(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = fstatSync(descriptor);
    if (!stat.isFile() || stat.nlink !== 1) {
      throw new Error("release inputs must be regular, nonlinked files");
    }
    return createHash("sha256").update(readFileSync(descriptor)).digest("hex");
  } finally {
    closeSync(descriptor);
  }
}

try {
  if (process.argv.length !== 2) throw new Error("unsupported preflight option");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const dashboard = join(root, "dashboard");
  const migrations = join(dashboard, "migrations");
  for (const path of [root, dashboard, migrations]) directory(path);
  if (
    JSON.stringify(readdirSync(migrations).sort()) !==
    JSON.stringify(["0001_init.sql", "0002_sample.sql"])
  ) {
    throw new Error("migration file set differs from the reviewed baseline");
  }
  for (const [file, hash] of reviewed) {
    if (fileHash(join(root, file)) !== hash) {
      throw new Error(`${file} differs from the reviewed baseline`);
    }
  }
  console.log("Reviewed Worker configuration, migrations and dependency lock match.");
  console.log(
    "Offline check only; production remains blocked. No provider access or migration was performed.",
  );
} catch (error) {
  console.error(`EvalBench release preflight stopped: ${error.message}`);
  process.exitCode = 1;
}
