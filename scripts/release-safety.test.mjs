import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const source = join(dirname(fileURLToPath(import.meta.url)), "..");
const inputs = [
  "dashboard/wrangler.jsonc",
  "dashboard/migrations/0001_init.sql",
  "dashboard/migrations/0002_sample.sql",
  "pnpm-lock.yaml",
];
const id = "11111111-1111-4111-8111-111111111111";

function localArgs(repo, force) {
  const dashboard = join(repo, "dashboard");
  return [
    "exec",
    "wrangler",
    "--config",
    join(dashboard, "wrangler.jsonc"),
    "d1",
    "migrations",
    "apply",
    "evalbench",
    "--local",
    "--persist-to",
    join(dashboard, ".wrangler", "state"),
    ...(force ? ["--force"] : []),
  ];
}

function isolated(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "evalbench-release-safety-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, "repo");
  const dashboard = join(repo, "dashboard");
  const bin = join(root, "bin");
  for (const folder of [bin, join(dashboard, "migrations"), join(repo, "scripts")]) {
    mkdirSync(folder, { recursive: true });
  }
  for (const file of [
    ...inputs,
    "scripts/setup-d1.sh",
    "scripts/setup-local-d1.mjs",
    "scripts/d1-id.mjs",
    "scripts/render-wrangler.mjs",
    "scripts/release-preflight.mjs",
  ]) {
    copyFileSync(join(source, file), join(repo, file));
  }
  const log = join(root, "provider-calls");
  const stub = join(bin, "pnpm");
  const state = join(dashboard, ".wrangler", "state");
  const outsideState = join(root, "outside-state");
  mkdirSync(join(outsideState, "v3", "d1"), { recursive: true });
  const expected = [localArgs(repo, true), localArgs(repo, false)];
  writeFileSync(
    stub,
    '#!/usr/bin/env node\nconst fs = require("node:fs"); const path = require("node:path");\nconst args = process.argv.slice(2);\n' +
      "fs.appendFileSync(" +
      JSON.stringify(log) +
      ', args.join(" ") + "\\n");\n' +
      "if (process.cwd() !== " +
      JSON.stringify(dashboard) +
      " || !" +
      JSON.stringify(expected) +
      ".some(x => JSON.stringify(x) === JSON.stringify(args))) process.exit(99);\n" +
      "const state = " +
      JSON.stringify(state) +
      ", outsideState = " +
      JSON.stringify(outsideState) +
      ";\n" +
      "const action = process.env.STUB_ACTION;\n" +
      'if (action === "create-state") { const d1 = path.join(state, "v3", "d1"); fs.mkdirSync(d1, {recursive:true}); fs.writeFileSync(path.join(d1,"synthetic.sqlite"),"synthetic new local state"); }\n' +
      'if (action === "state-swap") { fs.renameSync(state, state + ".parked"); fs.symlinkSync(outsideState, state); }\n' +
      'if (action === "config-change") fs.appendFileSync(' +
      JSON.stringify(join(dashboard, "wrangler.jsonc")) +
      ', "// synthetic changed config\\n");\n' +
      'if (action === "migration-change") fs.appendFileSync(' +
      JSON.stringify(join(dashboard, "migrations", "0001_init.sql")) +
      ', "-- synthetic changed migration\\n");\n' +
      "process.exit(Number(process.env.STUB_STATUS));\n",
  );
  chmodSync(stub, 0o755);
  for (const name of ["wrangler", "curl", "wget", "npx"]) {
    const file = join(bin, name);
    writeFileSync(file, '#!/bin/sh\nprintf "%s" called >> "' + log + '"\nexit 99\n');
    chmodSync(file, 0o755);
  }
  const cachedId = join(dashboard, ".d1-database-id");
  const generated = join(dashboard, ".wrangler-deploy.jsonc");
  const outside = join(root, "outside-config");
  writeFileSync(cachedId, id);
  writeFileSync(outside, "outside synthetic marker");
  symlinkSync(outside, generated);
  function run(file, args = [], overrides = {}, input = "") {
    if (existsSync(log)) unlinkSync(log);
    const env = {
      HOME: root,
      PATH: [bin, dirname(process.execPath), "/usr/bin", "/bin"].join(":"),
      STUB_STATUS: "0",
      ...overrides,
    };
    const result = spawnSync(
      file.endsWith(".sh") ? "/bin/bash" : process.execPath,
      [join(repo, "scripts", file), ...args],
      { cwd: root, env, input, encoding: "utf8", timeout: 5000 },
    );
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    assert.equal(readFileSync(cachedId, "utf8"), id);
    assert.equal(realpathSync(generated), outside);
    assert.equal(readFileSync(outside, "utf8"), "outside synthetic marker");
    return {
      ...result,
      calls: existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [],
    };
  }
  return { repo, root, run, state, outsideState };
}

for (const value of ["1", "", "true", "remote", "2", " 0", "no"]) {
  test(
    "remote or unrecognized environment value " +
      JSON.stringify(value) +
      " stops before any command",
    (t) => {
      const { run } = isolated(t);
      const result = run("setup-d1.sh", [], { EVALBENCH_D1_REMOTE: value });
      assert.equal(result.status, 1);
      assert.deepEqual(result.calls, []);
      assert.match(result.stderr, /remote setup is blocked/);
      assert.equal(result.stdout, "");
    },
  );
}

for (const args of [["--remote"], ["--remote", "--force"], ["--local"], ["--env", "preview"]]) {
  test("unrecognized setup arguments " + args.join(" ") + " fail closed", (t) => {
    const { run } = isolated(t);
    const result = run("setup-d1.sh", args);
    assert.equal(result.status, 1);
    assert.deepEqual(result.calls, []);
  });
}

for (const env of [{}, { EVALBENCH_D1_REMOTE: "0" }]) {
  test(
    "documented local setup retains only the original local migration command " +
      JSON.stringify(env),
    (t) => {
      const { repo, run } = isolated(t);
      const result = run("setup-d1.sh", [], env);
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(result.calls, [localArgs(repo, true).join(" ")]);
    },
  );
}

test("a failed local migration propagates its exit without remote fallback", (t) => {
  const { repo, run } = isolated(t);
  const result = run("setup-d1.sh", [], { STUB_STATUS: "71" });
  assert.equal(result.status, 71);
  assert.deepEqual(result.calls, [localArgs(repo, true).join(" ")]);
});

for (const input of [
  "[]",
  "not JSON",
  JSON.stringify([{ name: "evalbench", uuid: id }]),
  JSON.stringify([
    { name: "evalbench", uuid: id },
    { name: "evalbench", uuid: "22222222-2222-4222-8222-222222222222" },
  ]),
]) {
  test("legacy identity selector cannot turn missing, malformed, valid or ambiguous metadata into release input", (t) => {
    const { run } = isolated(t);
    const result = run("d1-id.mjs", ["list"], {}, input);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.deepEqual(result.calls, []);
  });
}

test("legacy create-output UUID guessing and deploy-config writing remain blocked", (t) => {
  const { run } = isolated(t);
  for (const [file, args] of [
    ["d1-id.mjs", ["text"]],
    ["render-wrangler.mjs", []],
  ]) {
    const result = run(file, args, {}, 'database_id = "' + id + '"');
    assert.equal(result.status, 1);
    assert.equal(result.stdout, "");
    assert.deepEqual(result.calls, []);
  }
});

test("exact frozen source inputs pass offline without creating or using a deploy config", (t) => {
  const { repo, run } = isolated(t);
  const result = run("release-preflight.mjs");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Offline check only; production remains blocked/);
  assert.deepEqual(result.calls, []);
  for (const file of inputs) {
    assert.deepEqual(readFileSync(join(repo, file)), readFileSync(join(source, file)));
  }
});

for (const file of inputs) {
  test("changed or missing " + file + " stops the offline comparison", (t) => {
    const { repo, run } = isolated(t);
    const path = join(repo, file);
    writeFileSync(path, Buffer.concat([readFileSync(path), Buffer.from("\n-- changed\n")]));
    for (const remove of [false, true]) {
      if (remove) unlinkSync(path);
      const result = run("release-preflight.mjs");
      assert.equal(result.status, 1);
      assert.deepEqual(result.calls, []);
    }
  });
}

test("a new migration is not eligible for the frozen input check", (t) => {
  const { repo, run } = isolated(t);
  writeFileSync(join(repo, "dashboard/migrations/0003_new.sql"), "-- synthetic migration");
  const result = run("release-preflight.mjs");
  assert.equal(result.status, 1);
  assert.deepEqual(result.calls, []);
});

test("linked config and migration directory fail without modifying their outside inputs", (t) => {
  const { repo, root, run } = isolated(t);
  const path = join(repo, "dashboard/wrangler.jsonc");
  const outside = join(root, "outside.jsonc");
  renameSync(path, outside);
  const bytes = readFileSync(outside);
  for (const link of [symlinkSync, linkSync]) {
    link(outside, path);
    assert.equal(run("release-preflight.mjs").status, 1);
    assert.deepEqual(readFileSync(outside), bytes);
    unlinkSync(path);
  }
  copyFileSync(outside, path);
  const migrations = join(repo, "dashboard/migrations");
  const outsideMigrations = join(root, "outside-migrations");
  renameSync(migrations, outsideMigrations);
  symlinkSync(outsideMigrations, migrations);
  assert.equal(run("release-preflight.mjs").status, 1);
  assert.deepEqual(
    readFileSync(join(outsideMigrations, "0001_init.sql")),
    readFileSync(join(source, "dashboard/migrations/0001_init.sql")),
  );
});

test("dashboard db:migrate uses the same local gate without forcing confirmation", (t) => {
  const { repo, run } = isolated(t);
  const pkg = JSON.parse(readFileSync(join(source, "dashboard/package.json"), "utf8"));
  assert.equal(pkg.scripts["db:migrate"], "node ../scripts/setup-local-d1.mjs --interactive-local");
  const result = run("setup-local-d1.mjs", ["--interactive-local"]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls, [localArgs(repo, false).join(" ")]);
  for (const value of ["", "1", "true"]) {
    const refused = run("setup-local-d1.mjs", ["--interactive-local"], {
      EVALBENCH_D1_REMOTE: value,
    });
    assert.equal(refused.status, 1);
    assert.deepEqual(refused.calls, []);
  }
  const invalid = run("setup-local-d1.mjs", ["--remote"]);
  assert.equal(invalid.status, 1);
  assert.deepEqual(invalid.calls, []);
});

for (const kind of [
  "dashboard-symlink",
  "config-symlink",
  "config-hardlink",
  "config-changed",
  "migrations-symlink",
  "migration-symlink",
  "migration-hardlink",
  "wrangler-symlink",
  "state-symlink",
  "v3-symlink",
  "d1-symlink",
  "nested-symlink",
  "db-symlink",
  "db-hardlink",
  "db-fifo",
]) {
  for (const interactive of [false, true]) {
    test(
      "local setup refuses " + kind + " before any synthetic migration (" + interactive + ")",
      (t) => {
        const { repo, root, run, state, outsideState } = isolated(t);
        const dashboard = join(repo, "dashboard");
        const config = join(dashboard, "wrangler.jsonc");
        const migrations = join(dashboard, "migrations");
        const first = join(migrations, "0001_init.sql");
        const outsideConfig = join(root, "reviewed-outside-config");
        const outsideMigration = join(root, "reviewed-outside-migration");
        copyFileSync(config, outsideConfig);
        copyFileSync(first, outsideMigration);
        const configBytes = readFileSync(outsideConfig);
        const migrationBytes = readFileSync(outsideMigration);
        const outsideD1 = join(outsideState, "v3", "d1");
        const outsideDb = join(outsideD1, "synthetic.sqlite");
        writeFileSync(outsideDb, "outside synthetic database marker");
        const d1 = join(state, "v3", "d1");
        const db = join(d1, "synthetic.sqlite");
        if (kind === "dashboard-symlink") {
          const parked = join(root, "parked-dashboard");
          renameSync(dashboard, parked);
          symlinkSync(parked, dashboard);
        } else if (kind === "config-symlink" || kind === "config-hardlink") {
          unlinkSync(config);
          (kind === "config-symlink" ? symlinkSync : linkSync)(outsideConfig, config);
        } else if (kind === "config-changed") {
          writeFileSync(config, Buffer.concat([configBytes, Buffer.from("\n// changed\n")]));
        } else if (kind === "migrations-symlink") {
          const parked = join(root, "parked-migrations");
          renameSync(migrations, parked);
          symlinkSync(parked, migrations);
        } else if (kind === "migration-symlink" || kind === "migration-hardlink") {
          unlinkSync(first);
          (kind === "migration-symlink" ? symlinkSync : linkSync)(outsideMigration, first);
        } else if (kind === "wrangler-symlink") {
          symlinkSync(outsideState, join(dashboard, ".wrangler"));
        } else if (kind === "state-symlink") {
          mkdirSync(dirname(state));
          symlinkSync(outsideState, state);
        } else if (kind === "v3-symlink") {
          mkdirSync(state, { recursive: true });
          symlinkSync(join(outsideState, "v3"), join(state, "v3"));
        } else if (kind === "d1-symlink") {
          mkdirSync(dirname(d1), { recursive: true });
          symlinkSync(outsideD1, d1);
        } else {
          mkdirSync(d1, { recursive: true });
          if (kind === "nested-symlink") symlinkSync(outsideD1, join(d1, "nested"));
          if (kind === "db-symlink") symlinkSync(outsideDb, db);
          if (kind === "db-hardlink") linkSync(outsideDb, db);
          if (kind === "db-fifo") {
            const created = spawnSync("/usr/bin/mkfifo", [db]);
            assert.ifError(created.error);
            assert.equal(created.status, 0);
          }
        }
        const result = interactive
          ? run("setup-local-d1.mjs", ["--interactive-local"])
          : run("setup-d1.sh");
        assert.equal(result.status, 1);
        assert.deepEqual(result.calls, []);
        assert.deepEqual(readFileSync(outsideConfig), configBytes);
        assert.deepEqual(readFileSync(outsideMigration), migrationBytes);
        assert.equal(readFileSync(outsideDb, "utf8"), "outside synthetic database marker");
      },
    );
  }
}

test("ordinary existing local D1 data and unrelated Wrangler state are not read or clobbered", (t) => {
  const { repo, run, state, outsideState } = isolated(t);
  const d1 = join(state, "v3", "d1");
  mkdirSync(d1, { recursive: true });
  const db = join(d1, "synthetic.sqlite");
  writeFileSync(db, "ordinary synthetic database marker");
  writeFileSync(db + "-wal", "ordinary SQLite sidecar marker");
  symlinkSync(outsideState, join(state, "v3", "kv"));
  const inode = lstatSync(db).ino;
  for (const interactive of [false, true]) {
    const result = interactive
      ? run("setup-local-d1.mjs", ["--interactive-local"])
      : run("setup-d1.sh");
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.calls, [localArgs(repo, !interactive).join(" ")]);
    assert.equal(lstatSync(db).ino, inode);
    assert.equal(readFileSync(db, "utf8"), "ordinary synthetic database marker");
    assert.equal(readFileSync(db + "-wal", "utf8"), "ordinary SQLite sidecar marker");
  }
});

test("normal first-local migration may create real D1 storage in the existing default root", (t) => {
  const { repo, run, state } = isolated(t);
  assert.equal(existsSync(state), false);
  const result = run("setup-d1.sh", [], { STUB_ACTION: "create-state" });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.calls, [localArgs(repo, true).join(" ")]);
  assert.equal(
    readFileSync(join(state, "v3", "d1", "synthetic.sqlite"), "utf8"),
    "synthetic new local state",
  );
});

test("a new stable local SQL migration is usable locally but not approved for production", (t) => {
  const { repo, run } = isolated(t);
  writeFileSync(join(repo, "dashboard/migrations/0003_new.sql"), "-- synthetic local migration");
  const local = run("setup-d1.sh");
  assert.equal(local.status, 0, local.stderr);
  assert.deepEqual(local.calls, [localArgs(repo, true).join(" ")]);
  const production = run("release-preflight.mjs");
  assert.equal(production.status, 1);
  assert.deepEqual(production.calls, []);
});

for (const action of ["state-swap", "config-change", "migration-change"]) {
  test(
    "observed " + action + " during the synthetic local migration cannot report success",
    (t) => {
      const { repo, run, state, outsideState } = isolated(t);
      mkdirSync(join(state, "v3", "d1"), { recursive: true });
      const outsideDb = join(outsideState, "v3", "d1", "synthetic.sqlite");
      writeFileSync(outsideDb, "outside synthetic database marker");
      const result = run("setup-d1.sh", [], { STUB_ACTION: action });
      assert.equal(result.status, 1);
      assert.deepEqual(result.calls, [localArgs(repo, true).join(" ")]);
      assert.equal(readFileSync(outsideDb, "utf8"), "outside synthetic database marker");
    },
  );
}
