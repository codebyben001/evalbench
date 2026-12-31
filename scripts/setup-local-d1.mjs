import { spawnSync } from "node:child_process";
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

// The exact reviewed configuration fixes the local migration directory and the
// existing default local D1 binding. Changing it needs separate review.
const configHash = "09484b11139c80dbb0e9a55b679cc718873bd7743903d8b5165d2fe57a5f8e16";

function optionalStat(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function directoryIdentity(path) {
  const stat = lstatSync(path);
  if (!stat.isDirectory() || stat.isSymbolicLink() || realpathSync(path) !== path) {
    throw new Error("local setup path must be a real in-checkout directory");
  }
  return `${stat.dev}:${stat.ino}`;
}

function fileIdentity(stat) {
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1) {
    throw new Error("local setup inputs must be regular, nonlinked files");
  }
  return `${stat.dev}:${stat.ino}`;
}

function fileSnapshot(path) {
  const identity = fileIdentity(lstatSync(path));
  if (realpathSync(path) !== path) throw new Error("local setup file resolves outside checkout");
  const descriptor = openSync(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const before = fstatSync(descriptor);
    if (fileIdentity(before) !== identity) throw new Error("local setup file was replaced");
    const hash = createHash("sha256").update(readFileSync(descriptor)).digest("hex");
    const after = fstatSync(descriptor);
    if (
      fileIdentity(after) !== identity ||
      before.size !== after.size ||
      before.mtimeMs !== after.mtimeMs ||
      before.ctimeMs !== after.ctimeMs ||
      fileIdentity(lstatSync(path)) !== identity ||
      realpathSync(path) !== path
    ) {
      throw new Error("local setup file changed during read");
    }
    return { identity, hash };
  } finally {
    closeSync(descriptor);
  }
}

function sourceSnapshot(paths) {
  const directories = [paths.root, paths.dashboard, paths.migrations].map(directoryIdentity);
  const config = fileSnapshot(paths.config);
  if (config.hash !== configHash)
    throw new Error("local setup configuration is not the reviewed input");
  const names = readdirSync(paths.migrations).sort();
  if (
    !names.includes("0001_init.sql") ||
    !names.includes("0002_sample.sql") ||
    names.some((name) => !name.endsWith(".sql"))
  ) {
    throw new Error("local setup migration set is not valid");
  }
  // Existing migrations plus any newly added local SQL must be real, stable
  // files. The distinct production preflight still freezes the exact known set.
  const migrations = names.map((name) => [name, fileSnapshot(join(paths.migrations, name))]);
  if (
    JSON.stringify([paths.root, paths.dashboard, paths.migrations].map(directoryIdentity)) !==
    JSON.stringify(directories)
  ) {
    throw new Error("local setup source directory changed");
  }
  return { directories, config, migrations };
}

// Wrangler 4.175.0 resolves --persist-to, then joins v3 and d1. Miniflare
// exposes the D1 storage as a writable disk. Check only path metadata, never
// SQLite contents or other Wrangler products' state.
function databaseDirectories(paths) {
  const directories = new Map();
  for (const prefix of [paths.wrangler, paths.state, join(paths.state, "v3"), paths.d1]) {
    if (!optionalStat(prefix)) return directories;
    directories.set(prefix, directoryIdentity(prefix));
  }
  let entries = 0;
  function scan(directory, depth) {
    if (depth > 32) throw new Error("D1 persistence path is too deeply nested");
    if (directoryIdentity(directory) !== directories.get(directory)) {
      throw new Error("D1 persistence directory was replaced during metadata scan");
    }
    for (const name of readdirSync(directory)) {
      if (++entries > 10000) throw new Error("D1 persistence path exceeds the metadata scan limit");
      const file = join(directory, name);
      const stat = lstatSync(file);
      if (stat.isDirectory() && !stat.isSymbolicLink()) {
        directories.set(file, directoryIdentity(file));
        scan(file, depth + 1);
      } else {
        fileIdentity(stat);
        if (realpathSync(file) !== file)
          throw new Error("D1 persistence file resolves outside checkout");
      }
    }
    if (directoryIdentity(directory) !== directories.get(directory)) {
      throw new Error("D1 persistence directory was replaced during metadata scan");
    }
  }
  scan(paths.d1, 0);
  return directories;
}

function checkScope(paths, source, previousDirectories, allowCreated = false) {
  if (JSON.stringify(sourceSnapshot(paths)) !== JSON.stringify(source)) {
    throw new Error("local setup config or migration inputs changed");
  }
  const current = databaseDirectories(paths);
  for (const [directory, identity] of previousDirectories) {
    if (current.get(directory) !== identity)
      throw new Error("D1 persistence directory was replaced");
  }
  if (!allowCreated && current.size !== previousDirectories.size) {
    throw new Error("D1 persistence directories changed before migration");
  }
}

try {
  const args = process.argv.slice(2);
  const interactive = args.length === 1 && args[0] === "--interactive-local";
  const remote = process.env.EVALBENCH_D1_REMOTE;
  if ((args.length !== 0 && !interactive) || (remote !== undefined && remote !== "0")) {
    throw new Error(
      "EvalBench remote setup is blocked; use pnpm db:setup only for local development.",
    );
  }
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const dashboard = join(root, "dashboard");
  const wrangler = join(dashboard, ".wrangler");
  const state = join(wrangler, "state");
  const paths = {
    root,
    dashboard,
    config: join(dashboard, "wrangler.jsonc"),
    migrations: join(dashboard, "migrations"),
    wrangler,
    state,
    d1: join(state, "v3", "d1"),
  };
  const source = sourceSnapshot(paths);
  const directories = databaseDirectories(paths);
  checkScope(paths, source, directories);
  const result = spawnSync(
    "pnpm",
    [
      "exec",
      "wrangler",
      "--config",
      paths.config,
      "d1",
      "migrations",
      "apply",
      "evalbench",
      "--local",
      "--persist-to",
      paths.state,
      ...(interactive ? [] : ["--force"]),
    ],
    { cwd: dashboard, stdio: "inherit" },
  );
  // A real local migration may create ordinary D1 directories and sidecars.
  // This guard is not a sandbox against hostile concurrent filesystem changes.
  checkScope(paths, source, directories, true);
  if (result.error || result.status === null) {
    throw new Error("local migration command did not complete", { cause: result.error });
  }
  process.exitCode = result.status;
} catch (error) {
  console.error(`EvalBench local setup stopped: ${error.message}`);
  process.exitCode = 1;
}
