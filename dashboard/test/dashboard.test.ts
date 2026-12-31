import { env, applyD1Migrations, SELF } from "cloudflare:test";
import {
  MOCK_AGENT_NOTICE,
  MOCK_UPLOAD_NOTICE,
  SAMPLE_NOTICE,
  uploadSchema,
  type UploadPayload,
} from "@evalbench/core";
import { beforeAll, describe, expect, it } from "vitest";
import { handle } from "../src/index.js";
import { consumeUpload, insertUpload } from "../src/store.js";

const REFERENCE = "11111111-1111-4111-8111-111111111111";
const INCOMPLETE = "22222222-2222-4222-8222-222222222222";
const LIVE_MODEL = "No live model was scored.";

type Migration = { name: string; queries: string[] };

function basic(user: string, password: string): string {
  const bytes = new TextEncoder().encode(`${user}:${password}`);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `Basic ${btoa(binary)}`;
}

function bindings(): Env & { TEST_MIGRATIONS: Migration[] } {
  return env as unknown as Env & { TEST_MIGRATIONS: Migration[] };
}

function mainHtml(html: string): string {
  const match = /<main\b[^>]*>([\s\S]*)<\/main>/.exec(html);
  if (!match?.[1]) throw new Error("page is missing main");
  return match[1];
}

function liveModelCount(html: string): number {
  return mainHtml(html).split(LIVE_MODEL).length - 1;
}

async function restoreSeededBoard(): Promise<void> {
  const db = bindings().DB;
  await db.batch([
    db.prepare("DROP TABLE IF EXISTS task_results"),
    db.prepare("DROP TABLE IF EXISTS runs"),
    db.prepare("DROP TABLE IF EXISTS upload_buckets"),
    db.prepare("DROP TABLE IF EXISTS d1_migrations"),
  ]);
  await applyD1Migrations(db, bindings().TEST_MIGRATIONS);
}

beforeAll(async () => {
  const bound = bindings();
  await applyD1Migrations(bound.DB, bound.TEST_MIGRATIONS);
});

function result(title: string): UploadPayload["results"][number] {
  return {
    schemaVersion: 1,
    taskId: "paginate",
    taskTitle: title,
    passed: true,
    passRate: 1,
    testsPassed: 1,
    testsFailed: 0,
    testsTotal: 1,
    cases: [{ name: "case", passed: true }],
    composite: 1,
    compositeBasis: "tests-and-rubric",
    weights: { tests: 0.75, rubric: 0.25 },
    latencyMs: 4,
    scoringLatencyMs: 1,
    usage: {
      inputTokens: 0,
      outputTokens: 0,
      costUsd: null,
      pricingKnown: false,
      incomplete: false,
    },
    diff: {
      filesChanged: 1,
      linesAdded: 1,
      linesRemoved: 0,
      binaryFiles: 0,
      patch: "diff --git a/src/paginate.js b/src/paginate.js\n",
      patchTruncated: false,
    },
    rubric: {
      judge: "mock",
      isMock: true,
      weighted: 1,
      criteria: [
        {
          id: "correctness",
          score: 4,
          weight: 1,
          rationale: "fixture",
          samples: [4, 4],
        },
      ],
      agreement: {
        samples: 2,
        unanimousRate: 1,
        withinOneRate: 1,
        method: "repeated-samples",
        note: "Mock judge samples are identical by construction.",
      },
    },
    instructionSha256: "ab".repeat(32),
    error: null,
  };
}

function payload(id: string, title = "Uploaded fixture"): UploadPayload {
  return uploadSchema.parse({
    run: {
      schemaVersion: 1,
      id,
      createdAt: "2026-12-16T03:00:00.000Z",
      agent: "mock",
      model: null,
      variant: "reference",
      isMock: true,
      suite: "builtin",
      label: "uploaded fixture",
      uploaderNote: "Uploaded during a test.",
      harnessVersion: "0.1.0",
    },
    results: [result(title)],
  });
}

function privateEnv(overrides: Partial<Env> = {}): Env {
  return { ...bindings(), BOARD_MODE: "private", ...overrides };
}

async function post(
  body: unknown,
  ip: string,
  headers: Record<string, string> = {},
  env: Env = privateEnv(),
): Promise<Response> {
  const text = JSON.stringify(body);
  return handle(
    new Request("https://evalbench-private.test/api/runs", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": String(new TextEncoder().encode(text).byteLength),
        authorization: "Bearer test-upload-token",
        "cf-connecting-ip": ip,
        ...headers,
      },
      body: text,
    }),
    env,
  );
}

async function privateGet(path: string): Promise<Response> {
  return handle(new Request(`https://evalbench-private.test${path}`), privateEnv());
}

describe("seeded dashboard", () => {
  it("shows the mock sample and does not present it as a model benchmark", async () => {
    const response = await SELF.fetch("https://evalbench.test/");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const html = await response.text();
    expect(html).toContain("#7c5cff");
    expect(html).toContain("https://codebyben.dev");
    expect(html).toContain("https://github.com/codebyben001/evalbench");
    expect(html).toContain("Every stored run is mock / scripted.");
    expect(html).toContain("These examples test the harness and cannot rank models.");
    expect(html).not.toContain(
      "Every stored run is mock / scripted. No live model was scored. These figures are harness fixtures, not model benchmarks.",
    );
    expect(liveModelCount(html)).toBe(1);
    expect(html).toContain("Hidden tests are withheld from the agent&#39;s workspace.");
    expect(html).toContain("Real scores are not shown until isolated grading exists.");
    expect(html).toContain("Passed -&gt; Failed");
    expect(html).toContain(REFERENCE);
    expect(html).toContain(INCOMPLETE);
    expect(html).toContain("json-pointer");
    expect(html).toContain("semver-compare");
    expect(html).toContain("Stored samples are mock.");
    expect(html).toContain("Why held");
    expect(html).toContain("Compare these two saved runs by task. Show regressions first.");
    expect(html).toContain("https://codebyben.dev/plugin");
    expect(html).toContain(`href="/compare?base=${REFERENCE}&amp;candidate=${INCOMPLETE}"`);
    expect(html).toContain('<th scope="col">Case</th>');
    expect(html).toContain('<th scope="row">json-pointer</th>');
    expect(html).toContain(">mock</span>");
    expect(html).toContain(">scripted</span>");
    expect(html.toLowerCase()).not.toContain("state of the art");
    expect(html).not.toContain("upload a JSONL");
  });

  it("labels the reference sample run and its pass count", async () => {
    const response = await SELF.fetch(`https://evalbench.test/runs/${REFERENCE}`);
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain(MOCK_AGENT_NOTICE);
    expect(html).toContain(SAMPLE_NOTICE);
    expect(html).toContain("10/10");
    expect(html).toContain("not a model benchmark");
    expect(html).not.toContain("test/hidden/");
  });

  it("shows the incomplete sample failing two tasks", async () => {
    const response = await SELF.fetch(`https://evalbench.test/runs/${INCOMPLETE}`);
    const html = await response.text();
    expect(html).toContain("8/10");
    expect(html).toContain("semver-compare");
    expect(html).toContain("json-pointer");
  });

  it("keeps the public leaderboard on the mock sample runs", async () => {
    const response = await SELF.fetch("https://evalbench.test/leaderboard");
    const html = await response.text();
    expect(html).not.toContain("Uploaded runs");
    expect(html).toContain("mock / scripted");
    expect(html).toContain("<h2>mock / scripted</h2>");
  });

  it("detects regressions from the reference sample to the incomplete sample", async () => {
    const response = await SELF.fetch(
      `https://evalbench.test/api/compare?base=${REFERENCE}&candidate=${INCOMPLETE}`,
    );
    expect(response.status).toBe(200);
    const body = await response.json<{
      ok: boolean;
      data: { regressionCount: number; shared: { taskId: string; regressed: boolean }[] };
    }>();
    expect(body.ok).toBe(true);
    expect(body.data.regressionCount).toBe(2);
    expect(
      body.data.shared
        .filter((row) => row.regressed)
        .map((row) => row.taskId)
        .sort(),
    ).toEqual(["json-pointer", "semver-compare"]);
    const page = await SELF.fetch(
      `https://evalbench.test/compare?base=${REFERENCE}&candidate=${INCOMPLETE}`,
    );
    const html = await page.text();
    expect(liveModelCount(html)).toBe(1);
    expect(html).toContain(REFERENCE);
    expect(html).toContain(INCOMPLETE);
    expect(html).toContain(
      "A regression is a case that went from Passed to Failed, or a composite drop of at least 0.05.",
    );
    expect(html).toContain("The Change column shows which tasks passed or failed.");
    expect(html).toContain("Hidden tests are withheld from the agent&#39;s workspace.");
    expect(html).toContain("Passed -&gt; Failed");
    expect(html).toContain('<th scope="col">Baseline</th>');
    expect(html).toContain('<th scope="col">Change</th>');
    expect(html).toContain('<th scope="row">json-pointer</th>');
    expect(html).toContain('<th scope="row">semver-compare</th>');
    expect(html).toContain("<td>Passed</td>");
    expect(html).toContain("<td>Failed</td>");
    expect(html).toContain("Why held");
    expect(html).toContain("https://codebyben.dev/plugin");
    expect(html).toContain("Regressions</span><b>2</b>");
    expect(html).toMatch(new RegExp(`value="${REFERENCE}"\\s+selected`));
    const seededOnly = await SELF.fetch(
      `https://evalbench.test/compare?base=${REFERENCE}&candidate=${INCOMPLETE}`,
    );
    expect(seededOnly.status).toBe(200);
    const seededHtml = await seededOnly.text();
    expect(seededHtml).toContain('<th scope="row">json-pointer</th>');
    expect(seededHtml).toContain('<th scope="row">semver-compare</th>');
    expect(seededHtml).toContain("<td>Passed</td>");
    expect(seededHtml).toContain("<td>Failed</td>");
    expect(seededHtml).toContain("Passed -&gt; Failed");
    const plain = await SELF.fetch("https://evalbench.test/compare");
    const plainHtml = await plain.text();
    expect(plainHtml).toContain("Passed -&gt; Failed");
    expect(plainHtml).toContain('<th scope="row">semver-compare</th>');
  });

  it("rejects a task id that is not a slug", async () => {
    const api = await SELF.fetch("https://evalbench.test/api/tasks/paginate'%20OR%201%3D1");
    expect(api.status).toBe(400);
    const page = await SELF.fetch("https://evalbench.test/tasks/bad_id");
    expect(page.status).toBe(400);
    expect(page.headers.get("content-type")).toContain("text/html");
  });
});

describe("preview gate", () => {
  const password = "preview-secret";
  const compareUrl = `https://evalbench.test/compare?base=${REFERENCE}&candidate=${INCOMPLETE}`;

  function gated(): Env {
    return { ...bindings(), PREVIEW_PASSWORD: password };
  }

  it("requires Basic auth as preview and hides the worker from indexing", async () => {
    const env = gated();
    const missing = await handle(new Request(compareUrl), env);
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toBe('Basic realm="preview", charset="UTF-8"');
    expect(missing.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(await missing.text()).toBe("Authentication required");

    const wrongPassword = await handle(
      new Request(compareUrl, { headers: { authorization: basic("preview", "nope") } }),
      env,
    );
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.headers.get("x-robots-tag")).toBe("noindex, nofollow");

    const wrongUser = await handle(
      new Request(compareUrl, { headers: { authorization: basic("visitor", password) } }),
      env,
    );
    expect(wrongUser.status).toBe(401);

    const bearer = await handle(
      new Request("https://evalbench.test/api/runs", {
        method: "POST",
        headers: { authorization: "Bearer test-upload-token" },
      }),
      env,
    );
    expect(bearer.status).toBe(401);

    const favicon = await handle(new Request("https://evalbench.test/favicon.svg"), env);
    expect(favicon.status).toBe(401);
    expect(favicon.headers.get("x-robots-tag")).toBe("noindex, nofollow");

    const allowed = await handle(
      new Request(compareUrl, { headers: { authorization: basic("preview", password) } }),
      env,
    );
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(allowed.headers.get("x-content-type-options")).toBe("nosniff");
    const html = await allowed.text();
    expect(html).toContain('<th scope="row">json-pointer</th>');
    expect(html).toContain('<th scope="row">semver-compare</th>');
    expect(html).toContain("Passed -&gt; Failed");
    expect(html).toContain("<td>Passed</td>");
    expect(html).toContain("<td>Failed</td>");
  });

  it("stays open when the preview secret is unset", async () => {
    const response = await handle(new Request(compareUrl), bindings());
    expect(response.status).toBe(200);
    expect(response.headers.get("x-robots-tag")).toBeNull();
    expect(response.headers.get("www-authenticate")).toBeNull();
    const empty = await handle(new Request(compareUrl), { ...bindings(), PREVIEW_PASSWORD: "" });
    expect(empty.status).toBe(200);
    expect(empty.headers.get("x-robots-tag")).toBeNull();
  });
});

describe("sample board", () => {
  const foreign = "55555555-5555-4555-8555-555555555501";

  it("rejects uploads before reading the body or resolving credentials", async () => {
    const before = await bindings()
      .DB.prepare("SELECT COUNT(*) AS n FROM runs")
      .first<{ n: number }>();
    const tokenPresent = await SELF.fetch("https://evalbench.test/api/runs", {
      method: "POST",
      headers: {
        authorization: "Bearer test-upload-token",
        "content-type": "application/json",
        "content-length": "2",
      },
      body: "{}",
    });
    expect(tokenPresent.status).toBe(403);
    const tokenBody = await tokenPresent.json<{ error: { code: string; message: string } }>();
    expect(tokenBody.error.code).toBe("sample_board");
    expect(tokenBody.error.message).toBe("The public sample board does not accept uploads");
    const missingAuth = await SELF.fetch("https://evalbench.test/api/runs", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "not-json",
    });
    expect(missingAuth.status).toBe(403);
    const after = await bindings()
      .DB.prepare("SELECT COUNT(*) AS n FROM runs")
      .first<{ n: number }>();
    expect(after?.n).toBe(before?.n);
  });

  it("keeps only the two sample ids in every public output", async () => {
    await restoreSeededBoard();
    expect(await insertUpload(bindings().DB, payload(foreign))).toBe("created");
    const listed = await SELF.fetch("https://evalbench.test/api/runs");
    const listedBody = await listed.json<{ data: { id: string }[] }>();
    expect(listedBody.data.map((run) => run.id).sort()).toEqual([REFERENCE, INCOMPLETE].sort());
    const overview = await (await SELF.fetch("https://evalbench.test/")).text();
    const runs = await (await SELF.fetch("https://evalbench.test/runs")).text();
    const leaderboard = await (await SELF.fetch("https://evalbench.test/leaderboard")).text();
    const compare = await (
      await SELF.fetch(`https://evalbench.test/compare?base=${REFERENCE}&candidate=${INCOMPLETE}`)
    ).text();
    const task = await (await SELF.fetch("https://evalbench.test/tasks/paginate")).text();
    const apiTask = await SELF.fetch("https://evalbench.test/api/tasks/paginate");
    const apiTaskBody = await apiTask.json<{ data: { run_id: string }[] }>();
    const board = await SELF.fetch("https://evalbench.test/api/leaderboard");
    const boardText = await board.text();
    for (const output of [overview, runs, leaderboard, compare, task, boardText]) {
      expect(output).not.toContain(foreign);
      expect(output).not.toContain(foreign.slice(0, 8));
    }
    expect(
      apiTaskBody.data.every((row) => row.run_id === REFERENCE || row.run_id === INCOMPLETE),
    ).toBe(true);
    expect(overview).toContain("Stored runs</span><b>2</b>");
    const hidden = await SELF.fetch(`https://evalbench.test/runs/${foreign}`);
    expect(hidden.status).toBe(404);
    const hiddenApi = await SELF.fetch(`https://evalbench.test/api/runs/${foreign}`);
    expect(hiddenApi.status).toBe(404);
    const foreignCompare = await SELF.fetch(
      `https://evalbench.test/api/compare?base=${REFERENCE}&candidate=${foreign}`,
    );
    expect(foreignCompare.status).toBe(404);
    await restoreSeededBoard();
  });

  it("does not fabricate a comparison when a seed is missing", async () => {
    await restoreSeededBoard();
    await bindings().DB.prepare("DELETE FROM task_results WHERE run_id = ?").bind(INCOMPLETE).run();
    await bindings().DB.prepare("DELETE FROM runs WHERE id = ?").bind(INCOMPLETE).run();
    const overview = await SELF.fetch("https://evalbench.test/");
    const overviewHtml = await overview.text();
    expect(overviewHtml).toContain("The scripted sample comparison is unavailable.");
    expect(overviewHtml).not.toContain("Regressions</span><b>2</b>");
    const compare = await SELF.fetch(
      `https://evalbench.test/compare?base=${REFERENCE}&candidate=${INCOMPLETE}`,
    );
    expect(compare.status).toBe(503);
    expect(await compare.text()).toContain("The scripted sample comparison is unavailable.");
    const api = await SELF.fetch(
      `https://evalbench.test/api/compare?base=${REFERENCE}&candidate=${INCOMPLETE}`,
    );
    expect(api.status).toBe(503);
    const apiBody = await api.json<{ error: { message: string } }>();
    expect(apiBody.error.message).toBe("The scripted sample comparison is unavailable.");
    await restoreSeededBoard();
  });

  it("treats a seed without mock provenance as unavailable", async () => {
    await restoreSeededBoard();
    await bindings().DB.prepare("UPDATE runs SET is_mock = 0 WHERE id = ?").bind(INCOMPLETE).run();
    const detail = await SELF.fetch(`https://evalbench.test/runs/${INCOMPLETE}`);
    expect(detail.status).toBe(404);
    const compare = await SELF.fetch(
      `https://evalbench.test/api/compare?base=${REFERENCE}&candidate=${INCOMPLETE}`,
    );
    expect(compare.status).toBe(503);
    await restoreSeededBoard();
  });

  it("keeps the public hostname in sample mode even if BOARD_MODE is private", async () => {
    await restoreSeededBoard();
    expect(await insertUpload(bindings().DB, payload(foreign))).toBe("created");
    const env = privateEnv();
    const upload = await handle(
      new Request("https://evalbench.codebyben.dev/api/runs", {
        method: "POST",
        headers: { authorization: "Bearer test-upload-token" },
      }),
      env,
    );
    expect(upload.status).toBe(403);
    const listed = await handle(new Request("https://evalbench.codebyben.dev/api/runs"), env);
    const body = await listed.json<{ data: { id: string }[] }>();
    expect(body.data.map((run) => run.id).sort()).toEqual([REFERENCE, INCOMPLETE].sort());
    await restoreSeededBoard();
  });
});

describe("uploads", () => {
  it("rejects a missing or wrong token and a mock run that denies isMock", async () => {
    const missing = await handle(
      new Request("https://evalbench-private.test/api/runs", { method: "POST" }),
      privateEnv(),
    );
    expect(missing.status).toBe(401);
    const wrong = await post(payload("33333333-3333-4333-8333-333333333301"), "203.0.113.11", {
      authorization: "Bearer not-the-token",
    });
    expect(wrong.status).toBe(401);
    const spoof = payload("33333333-3333-4333-8333-333333333302");
    spoof.run.isMock = false;
    const spoofed = await post(spoof, "203.0.113.12");
    expect(spoofed.status).toBe(400);
    const extra = payload("33333333-3333-4333-8333-333333333303");
    const extraResponse = await post({ ...extra, isSample: true }, "203.0.113.14");
    expect(extraResponse.status).toBe(400);
  });

  it("stores a token-authenticated upload, dedupes it, and escapes the title", async () => {
    const id = "33333333-3333-4333-8333-333333333310";
    const title = `<script>alert("xss")</script>`;
    const created = await post(payload(id, title), "203.0.113.10");
    expect(created.status).toBe(201);
    const again = await post(payload(id, title), "203.0.113.10");
    expect(again.status).toBe(200);
    const body = await again.json<{ data: { deduped: boolean } }>();
    expect(body.data.deduped).toBe(true);
    const page = await privateGet(`/runs/${id}`);
    const html = await page.text();
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert");
    expect(html).toContain(MOCK_UPLOAD_NOTICE);
    expect(html).not.toContain(MOCK_AGENT_NOTICE);
    expect(html).not.toContain(">scripted</span>");
    const overview = await privateGet("/");
    const overviewHtml = await overview.text();
    expect(overviewHtml).toContain("Not every stored run is labeled scripted.");
    expect(overviewHtml).toContain("The figures describe how the test harness behaved.");
    expect(overviewHtml).not.toContain("Every stored run is mock / scripted.");
    expect(overviewHtml).not.toContain("These examples test the harness and cannot rank models.");
    expect(liveModelCount(overviewHtml)).toBe(1);
    const leaderboard = await privateGet("/leaderboard");
    const leaderboardHtml = await leaderboard.text();
    expect(leaderboardHtml).toContain("<h2>mock</h2>");
    expect(leaderboardHtml).toContain("Uploaded runs");
    const cli = payload("33333333-3333-4333-8333-333333333311");
    cli.run.agent = "cli";
    cli.run.isMock = false;
    cli.run.variant = null;
    const cliResponse = await post(cli, "203.0.113.18");
    expect(cliResponse.status).toBe(201);
    const cliPage = await privateGet("/runs/33333333-3333-4333-8333-333333333311");
    expect(await cliPage.text()).toContain("Uploaded by a holder of the upload token");
    const conflict = payload(id);
    const original = conflict.results[0];
    if (!original) throw new Error("fixture missing a result");
    conflict.results = [{ ...original, taskId: "csv-format", taskTitle: "other" }];
    const conflicted = await post(conflict, "203.0.113.17");
    expect(conflicted.status).toBe(409);
  });

  it("does not key the upload limit on X-Forwarded-For", async () => {
    await post(payload("33333333-3333-4333-8333-333333333320"), "203.0.113.15", {
      "x-forwarded-for": "198.51.100.9",
    });
    const rows = await bindings()
      .DB.prepare("SELECT bucket FROM upload_buckets")
      .all<{ bucket: string }>();
    const buckets = rows.results.map((row) => row.bucket).join("\n");
    expect(buckets).not.toContain("198.51.100.9");
    expect(buckets).toContain("203.0.113.15");
  });

  it("stops an address once the D1 hourly upload limit is reached", async () => {
    const ip = "203.0.113.40";
    const limit = Number(bindings().UPLOAD_LIMIT_PER_HOUR);
    for (let index = 0; index < limit; index += 1) {
      const allowed = await consumeUpload(bindings().DB, ip, Date.now(), limit, 10_000);
      expect(allowed).toBe(true);
    }
    const blocked = await post(payload("33333333-3333-4333-8333-333333333330"), ip);
    expect(blocked.status).toBe(429);
    const body = await blocked.json<{ error: { message: string } }>();
    expect(body.error.message).toBe("Upload limit reached");
  });

  it("reports uploads disabled when the secret is unset", async () => {
    const disabled = privateEnv({ UPLOAD_TOKEN: undefined });
    const response = await handle(
      new Request("https://evalbench-private.test/api/runs", {
        method: "POST",
        headers: { authorization: "Bearer test-upload-token", "cf-connecting-ip": "203.0.113.50" },
      }),
      disabled,
    );
    expect(response.status).toBe(503);
  });

  it("returns the platform limiter response before touching the body", async () => {
    const limited = privateEnv({
      UPLOAD_RATE_LIMIT: { limit: () => Promise.resolve({ success: false }) },
    });
    const response = await handle(
      new Request("https://evalbench-private.test/api/runs", {
        method: "POST",
        headers: { "cf-connecting-ip": "203.0.113.51" },
      }),
      limited,
    );
    expect(response.status).toBe(429);
    const body = await response.json<{ error: { message: string } }>();
    expect(body.error.message).toBe("Too many requests");
  });
});

describe("sample notice states", () => {
  it("keeps the live-model sentence once and uses the matching collection banner", async () => {
    await restoreSeededBoard();

    const allScripted = await SELF.fetch("https://evalbench.test/");
    const allScriptedHtml = await allScripted.text();
    expect(liveModelCount(allScriptedHtml)).toBe(1);
    expect(allScriptedHtml).toContain(
      "Every stored run is mock / scripted. These examples test the harness and cannot rank models.",
    );
    expect(allScriptedHtml).not.toContain(
      "Every stored run is mock. Not every stored run is labeled scripted.",
    );

    const seededCompare = await SELF.fetch(
      `https://evalbench.test/compare?base=${REFERENCE}&candidate=${INCOMPLETE}`,
    );
    const seededCompareHtml = await seededCompare.text();
    expect(liveModelCount(seededCompareHtml)).toBe(1);
    expect(seededCompareHtml).toContain(REFERENCE);
    expect(seededCompareHtml).toContain(INCOMPLETE);
    expect(seededCompareHtml).toContain(
      "A regression is a case that went from Passed to Failed, or a composite drop of at least 0.05.",
    );
    expect(seededCompareHtml).toContain("The Change column shows which tasks passed or failed.");
    expect(seededCompareHtml).toContain("mock / scripted, reference");
    expect(seededCompareHtml).toContain("mock / scripted,");
    expect(seededCompareHtml).toContain("incomplete");
    expect(seededCompareHtml).toContain("<td>Passed</td>");
    expect(seededCompareHtml).toContain("<td>Failed</td>");

    const mixedId = "44444444-4444-4444-8444-444444444401";
    expect((await post(payload(mixedId), "203.0.113.61")).status).toBe(201);
    const mixed = await privateGet("/");
    const mixedHtml = await mixed.text();
    expect(liveModelCount(mixedHtml)).toBe(1);
    expect(mixedHtml).toContain(
      "Every stored run is mock. Not every stored run is labeled scripted. The figures describe how the test harness behaved.",
    );
    expect(mixedHtml).not.toContain("Every stored run is mock / scripted.");
    expect(mixedHtml).not.toContain("These examples test the harness and cannot rank models.");
    const mixedRun = await privateGet(`/runs/${mixedId}`);
    const mixedRunHtml = await mixedRun.text();
    expect(mixedRunHtml).toContain(">mock</span>");
    expect(mixedRunHtml).not.toContain(">scripted</span>");
    const publicMixed = await SELF.fetch("https://evalbench.test/");
    const publicMixedHtml = await publicMixed.text();
    expect(publicMixedHtml).not.toContain(mixedId);
    expect(publicMixedHtml).toContain("Every stored run is mock / scripted.");

    const uploaded = payload("44444444-4444-4444-8444-444444444402");
    uploaded.run.agent = "cli";
    uploaded.run.isMock = false;
    uploaded.run.variant = null;
    expect((await post(uploaded, "203.0.113.62")).status).toBe(201);
    const withUpload = await privateGet("/");
    const withUploadHtml = await withUpload.text();
    expect(withUploadHtml).toContain(
      "Mock runs are listed apart from uploaded runs. Not every mock run is labeled scripted.",
    );
    expect(withUploadHtml).toContain("Uploaded runs are not attested by evalbench.");
    expect(withUploadHtml).not.toContain("The figures describe how the test harness behaved.");
    expect(withUploadHtml).not.toContain("These examples test the harness and cannot rank models.");
    expect(withUploadHtml).not.toContain("Every stored run is mock / scripted.");
    const uploadedRun = await privateGet("/runs/44444444-4444-4444-8444-444444444402");
    const uploadedRunHtml = await uploadedRun.text();
    expect(uploadedRunHtml).toContain(">uploaded</span>");
    expect(uploadedRunHtml).not.toContain(">scripted</span>");
    expect(uploadedRunHtml).toContain("Uploaded by a holder of the upload token");
    const publicUpload = await SELF.fetch(
      "https://evalbench.test/runs/44444444-4444-4444-8444-444444444402",
    );
    expect(publicUpload.status).toBe(404);

    await bindings().DB.batch([
      bindings().DB.prepare("DELETE FROM task_results"),
      bindings().DB.prepare("DELETE FROM runs"),
    ]);
    const empty = await SELF.fetch("https://evalbench.test/");
    const emptyHtml = await empty.text();
    expect(emptyHtml).toContain("The scripted sample comparison is unavailable.");
    expect(emptyHtml).not.toContain("Every stored run is mock");
    expect(emptyHtml).not.toContain("The figures describe how the test harness behaved.");
    expect(emptyHtml).not.toContain("These examples test the harness and cannot rank models.");
    expect(liveModelCount(emptyHtml)).toBe(1);

    await restoreSeededBoard();
    await bindings().DB.prepare("DELETE FROM task_results WHERE run_id = ?").bind(INCOMPLETE).run();
    await bindings().DB.prepare("DELETE FROM runs WHERE id = ?").bind(INCOMPLETE).run();
    const missing = await SELF.fetch("https://evalbench.test/");
    const missingHtml = await missing.text();
    expect(missingHtml).toContain("The scripted sample comparison is unavailable.");
    expect(missingHtml).toContain(REFERENCE);
    expect(missingHtml).toContain(INCOMPLETE);
    expect(liveModelCount(missingHtml)).toBe(1);
    expect(missingHtml).toContain(
      "Every stored run is mock / scripted. These examples test the harness and cannot rank models.",
    );
    expect(missingHtml).not.toContain("The figures describe how the test harness behaved.");

    await restoreSeededBoard();
  });
});

describe("database setup", () => {
  it("serves a setup message when the tables are missing, then recovers", async () => {
    const db = bindings().DB;
    await db.batch([
      db.prepare("DROP TABLE IF EXISTS task_results"),
      db.prepare("DROP TABLE IF EXISTS runs"),
      db.prepare("DROP TABLE IF EXISTS upload_buckets"),
      db.prepare("DROP TABLE IF EXISTS d1_migrations"),
    ]);
    const down = await SELF.fetch("https://evalbench.test/");
    expect(down.status).toBe(503);
    const unavailable = await down.text();
    expect(unavailable).toContain("Database not ready");
    expect(unavailable).toContain("Board data is temporarily unavailable. Please try again later.");
    expect(unavailable).not.toContain("setup-d1.sh");
    expect(unavailable).not.toContain("0002_sample.sql");
    const apiDown = await SELF.fetch("https://evalbench.test/api/runs");
    expect(apiDown.status).toBe(503);
    expect(await apiDown.json()).toEqual({
      ok: false,
      error: {
        code: "unmigrated",
        message: "Board data is temporarily unavailable. Please try again later.",
      },
    });
    await applyD1Migrations(db, bindings().TEST_MIGRATIONS);
    const up = await SELF.fetch("https://evalbench.test/");
    expect(up.status).toBe(200);
    expect(await up.text()).toContain(REFERENCE.slice(0, 8));
  });
});
