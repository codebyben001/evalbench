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
import { consumeUpload } from "../src/store.js";

const REFERENCE = "11111111-1111-4111-8111-111111111111";
const INCOMPLETE = "22222222-2222-4222-8222-222222222222";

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

async function post(
  body: unknown,
  ip: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  const text = JSON.stringify(body);
  return SELF.fetch("https://evalbench.test/api/runs", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "content-length": String(new TextEncoder().encode(text).byteLength),
      authorization: "Bearer test-upload-token",
      "cf-connecting-ip": ip,
      ...headers,
    },
    body: text,
  });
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
    expect(html).toContain("No live model was scored.");
    expect(html).toContain("not model benchmarks");
    expect(html).toContain("Hidden tests are withheld from the agent&#39;s workspace.");
    expect(html).toContain("Real scores are not shown until isolated grading exists.");
    expect(html).toContain("Passed -&gt; Failed");
    expect(html).toContain("json-pointer");
    expect(html).toContain("semver-compare");
    expect(html).toContain(`href="/compare?base=${REFERENCE}&amp;candidate=${INCOMPLETE}"`);
    expect(html).toContain('<th scope="col">Case</th>');
    expect(html).toContain('<th scope="row">json-pointer</th>');
    expect(html).toContain(">mock</span>");
    expect(html).toContain(">scripted</span>");
    expect(html.toLowerCase()).not.toContain("state of the art");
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

  it("keeps mock runs out of the uploaded leaderboard", async () => {
    const response = await SELF.fetch("https://evalbench.test/leaderboard");
    const html = await response.text();
    expect(html).toContain("Uploaded runs");
    expect(html).toContain("None stored.");
    expect(html).toContain("mock / scripted");
    expect(html.indexOf("None stored.")).toBeLessThan(html.indexOf("<h2>mock / scripted</h2>"));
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
    expect(html).toContain("No live model was scored.");
    expect(html).toContain("Passed -&gt; Failed");
    expect(html).toContain('<th scope="col">Baseline</th>');
    expect(html).toContain('<th scope="row">json-pointer</th>');
    expect(html).toContain('<th scope="row">semver-compare</th>');
    expect(html).toContain("<td>Passed</td>");
    expect(html).toContain("<td>Failed</td>");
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

describe("uploads", () => {
  it("rejects a missing or wrong token and a mock run that denies isMock", async () => {
    const missing = await SELF.fetch("https://evalbench.test/api/runs", { method: "POST" });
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
    const page = await SELF.fetch(`https://evalbench.test/runs/${id}`);
    const html = await page.text();
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert");
    expect(html).toContain(MOCK_UPLOAD_NOTICE);
    expect(html).not.toContain(MOCK_AGENT_NOTICE);
    expect(html).not.toContain(">scripted</span>");
    const overview = await SELF.fetch("https://evalbench.test/");
    const overviewHtml = await overview.text();
    expect(overviewHtml).toContain("Not every stored run is labeled scripted.");
    expect(overviewHtml).not.toContain("Every stored run is mock / scripted.");
    const leaderboard = await SELF.fetch("https://evalbench.test/leaderboard");
    expect(await leaderboard.text()).toContain("<h2>mock</h2>");
    const cli = payload("33333333-3333-4333-8333-333333333311");
    cli.run.agent = "cli";
    cli.run.isMock = false;
    cli.run.variant = null;
    const cliResponse = await post(cli, "203.0.113.18");
    expect(cliResponse.status).toBe(201);
    const cliPage = await SELF.fetch(
      "https://evalbench.test/runs/33333333-3333-4333-8333-333333333311",
    );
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
    const disabled = { ...bindings(), UPLOAD_TOKEN: undefined };
    const response = await handle(
      new Request("https://evalbench.test/api/runs", {
        method: "POST",
        headers: { authorization: "Bearer test-upload-token", "cf-connecting-ip": "203.0.113.50" },
      }),
      disabled,
    );
    expect(response.status).toBe(503);
  });

  it("returns the platform limiter response before touching the body", async () => {
    const limited = {
      ...bindings(),
      UPLOAD_RATE_LIMIT: { limit: () => Promise.resolve({ success: false }) },
    };
    const response = await handle(
      new Request("https://evalbench.test/api/runs", {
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
    expect(await down.text()).toContain("Database not ready");
    await applyD1Migrations(db, bindings().TEST_MIGRATIONS);
    const up = await SELF.fetch("https://evalbench.test/");
    expect(up.status).toBe(200);
    expect(await up.text()).toContain(REFERENCE.slice(0, 8));
  });
});
