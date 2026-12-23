import {
  LIMITS,
  SAMPLE_BASELINE_ID,
  SAMPLE_CANDIDATE_ID,
  collectionHonesty,
  formatIssues,
  tokensMatch,
  uploadSchema,
  type RunComparison,
} from "@evalbench/core";
import { FAVICON } from "./html.js";
import {
  comparePage,
  leaderboardPage,
  messagePage,
  overviewPage,
  runPage,
  runsPage,
  taskPage,
} from "./pages.js";
import {
  SAMPLE_UNAVAILABLE,
  StoreError,
  compareStored,
  consumeUpload,
  counts,
  getRun,
  insertUpload,
  leaderboard,
  listRuns,
  resultsForRun,
  resultsForTask,
} from "./store.js";

const TASK_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLIC_HOSTNAME = "evalbench.codebyben.dev";

function sampleMode(request: Request, env: Env): boolean {
  if (new URL(request.url).hostname.toLowerCase() === PUBLIC_HOSTNAME) return true;
  return env.BOARD_MODE !== "private";
}

function previewEnabled(env: Env): boolean {
  return typeof env.PREVIEW_PASSWORD === "string" && env.PREVIEW_PASSWORD.length > 0;
}

function decodeBasic(header: string): { user: string; pass: string } | null {
  if (header.length === 0 || header.length > 2048) return null;
  const match = /^Basic ([A-Za-z0-9+/]+=*)$/.exec(header);
  if (!match?.[1]) return null;
  try {
    const bytes = Uint8Array.from(atob(match[1]), (char) => char.charCodeAt(0));
    const decoded = new TextDecoder().decode(bytes);
    const split = decoded.indexOf(":");
    if (split < 0) return null;
    return { user: decoded.slice(0, split), pass: decoded.slice(split + 1) };
  } catch {
    return null;
  }
}

async function previewAllowed(request: Request, password: string): Promise<boolean> {
  const parsed = decodeBasic(request.headers.get("authorization") ?? "");
  const [userOk, passOk] = await Promise.all([
    tokensMatch(parsed?.user ?? "", "preview"),
    tokensMatch(parsed?.pass ?? "", password),
  ]);
  return userOk && passOk;
}

function withPreview(response: Response, env: Env): Response {
  if (previewEnabled(env)) response.headers.set("x-robots-tag", "noindex, nofollow");
  return response;
}

function securityHeaders(contentType: string): Headers {
  const headers = new Headers({
    "content-type": contentType,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "content-security-policy":
      "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    "cache-control": "no-store",
  });
  return headers;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: securityHeaders("application/json; charset=utf-8"),
  });
}

function htmlResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: securityHeaders("text/html; charset=utf-8") });
}

function clientIp(request: Request): string {
  const value = request.headers.get("cf-connecting-ip") ?? "";
  if (/^[a-fA-F0-9:.]{1,64}$/.test(value)) return value;
  return "unknown";
}

function bearer(request: Request): string | null {
  const match = /^Bearer ([!-~]{1,256})$/.exec(request.headers.get("authorization") ?? "");
  return match?.[1] ?? null;
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10_000) return fallback;
  return parsed;
}

async function readLimited(request: Request, maxBytes: number): Promise<Uint8Array | Response> {
  const declared = Number(request.headers.get("content-length") ?? "");
  if (!Number.isInteger(declared) || declared < 2 || declared > maxBytes) {
    return json(
      {
        ok: false,
        error: { code: "body_too_large", message: "Content-Length is missing or over the cap" },
      },
      413,
    );
  }
  const reader = request.body?.getReader();
  if (!reader)
    return json({ ok: false, error: { code: "empty_body", message: "Body is required" } }, 400);
  const chunks: Uint8Array[] = [];
  let total = 0;
  let finished = false;
  while (!finished) {
    const next: { done: boolean; value?: Uint8Array } = await reader.read();
    if (next.done || !(next.value instanceof Uint8Array)) {
      finished = true;
      continue;
    }
    const value = next.value;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return json(
        { ok: false, error: { code: "body_too_large", message: "Body exceeds the cap" } },
        413,
      );
    }
    chunks.push(value);
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

function missingTable(error: unknown): boolean {
  const message = error instanceof Error ? error.message : "";
  return message.includes("no such table");
}

async function limited(request: Request, env: Env, write: boolean): Promise<Response | null> {
  const limiter = write ? env.UPLOAD_RATE_LIMIT : env.PUBLIC_RATE_LIMIT;
  const decision = await limiter.limit({ key: `${clientIp(request)}:${write ? "write" : "read"}` });
  if (!decision.success) {
    return json({ ok: false, error: { code: "rate_limited", message: "Too many requests" } }, 429);
  }
  return null;
}

export async function handle(request: Request, env: Env): Promise<Response> {
  if (previewEnabled(env)) {
    const allowed = await previewAllowed(request, env.PREVIEW_PASSWORD ?? "");
    if (!allowed) {
      const headers = securityHeaders("text/plain; charset=utf-8");
      headers.set("www-authenticate", 'Basic realm="preview", charset="UTF-8"');
      return withPreview(new Response("Authentication required", { status: 401, headers }), env);
    }
  }
  return withPreview(await dispatch(request, env), env);
}

async function dispatch(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (request.method === "GET" && path === "/favicon.svg") {
    return new Response(FAVICON, { headers: securityHeaders("image/svg+xml") });
  }
  const write = request.method === "POST" && path === "/api/runs";
  if (request.method !== "GET" && !write)
    return json({ ok: false, error: { code: "method", message: "Method not allowed" } }, 405);
  if (write && sampleMode(request, env)) {
    return json(
      {
        ok: false,
        error: {
          code: "sample_board",
          message: "The public sample board does not accept uploads",
        },
      },
      403,
    );
  }
  const blocked = await limited(request, env, write);
  if (blocked) return blocked;
  try {
    if (write) return await upload(request, env);
    return await read(request, env, path, url);
  } catch (error) {
    if (error instanceof StoreError) {
      if (request.method === "GET" && !path.startsWith("/api/")) {
        return htmlResponse(messagePage("Not available", error.message, ""), error.status);
      }
      return json({ ok: false, error: { code: "store", message: error.message } }, error.status);
    }
    if (missingTable(error)) {
      const message =
        "D1 has no evalbench tables. Run scripts/setup-d1.sh so the migrations, including the sample run, are applied.";
      if (path.startsWith("/api/"))
        return json({ ok: false, error: { code: "unmigrated", message } }, 503);
      return htmlResponse(
        messagePage(
          "Database not ready",
          message,
          "The sample run is inserted by migration 0002_sample.sql.",
        ),
        503,
      );
    }
    console.error(
      JSON.stringify({
        message: "request failed",
        path,
        error: error instanceof Error ? error.message : "unknown",
      }),
    );
    return json({ ok: false, error: { code: "internal", message: "Internal error" } }, 500);
  }
}

async function upload(request: Request, env: Env): Promise<Response> {
  if (!env.UPLOAD_TOKEN) {
    return json(
      {
        ok: false,
        error: {
          code: "uploads_disabled",
          message: "Set the UPLOAD_TOKEN secret before uploading",
        },
      },
      503,
    );
  }
  const token = bearer(request);
  if (!token)
    return json(
      { ok: false, error: { code: "unauthorized", message: "Upload token rejected" } },
      401,
    );
  const allowed = await consumeUpload(
    env.DB,
    clientIp(request),
    Date.now(),
    positiveInt(env.UPLOAD_LIMIT_PER_HOUR, 30),
    positiveInt(env.UPLOAD_GLOBAL_PER_HOUR, 120),
  );
  if (!allowed)
    return json(
      { ok: false, error: { code: "rate_limited", message: "Upload limit reached" } },
      429,
    );
  const authorized = await tokensMatch(token, env.UPLOAD_TOKEN);
  if (!authorized)
    return json(
      { ok: false, error: { code: "unauthorized", message: "Upload token rejected" } },
      401,
    );
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return json(
      {
        ok: false,
        error: { code: "unsupported_type", message: "Content-Type must be application/json" },
      },
      415,
    );
  }
  const bytes = await readLimited(request, LIMITS.maxBodyBytes);
  if (bytes instanceof Response) return bytes;
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return json({ ok: false, error: { code: "invalid_json", message: "Body is not JSON" } }, 400);
  }
  const result = uploadSchema.safeParse(parsed);
  if (!result.success) {
    return json(
      {
        ok: false,
        error: {
          code: "invalid_body",
          message: "Request failed validation",
          issues: formatIssues(result.error),
        },
      },
      400,
    );
  }
  const outcome = await insertUpload(env.DB, result.data);
  return json(
    { ok: true, data: { id: result.data.run.id, deduped: outcome === "duplicate" } },
    outcome === "created" ? 201 : 200,
  );
}

async function read(request: Request, env: Env, path: string, url: URL): Promise<Response> {
  if (request.method !== "GET")
    return json({ ok: false, error: { code: "method", message: "Method not allowed" } }, 405);
  const sampleOnly = sampleMode(request, env);
  if (path === "/health") {
    await env.DB.prepare("SELECT 1 AS ok").first();
    return json({ ok: true });
  }
  if (path === "/api/runs") {
    const runs = await listRuns(env.DB, sampleOnly);
    return json({ ok: true, data: runs });
  }
  if (path === "/api/leaderboard") {
    const data = await leaderboard(env.DB, sampleOnly);
    return json({ ok: true, data });
  }
  if (path === "/api/compare") return compareResponse(env, url, true, sampleOnly);
  const runMatch = /^\/api\/runs\/([^/]+)$/.exec(path);
  if (runMatch?.[1]) return runResponse(env, runMatch[1], true, sampleOnly);
  const taskMatch = /^\/api\/tasks\/([^/]+)$/.exec(path);
  if (taskMatch?.[1]) return taskResponse(env, taskMatch[1], true, sampleOnly);
  if (path === "/") {
    const [stats, runs, comparison] = await Promise.all([
      counts(env.DB, sampleOnly),
      listRuns(env.DB, sampleOnly),
      sampleComparison(env, sampleOnly),
    ]);
    return htmlResponse(overviewPage({ runs, comparison, sampleBoard: sampleOnly, ...stats }));
  }
  if (path === "/runs") {
    const [stats, runs] = await Promise.all([
      counts(env.DB, sampleOnly),
      listRuns(env.DB, sampleOnly),
    ]);
    return htmlResponse(runsPage(runs, collectionHonesty(stats), sampleOnly));
  }
  if (path === "/leaderboard") {
    const [stats, data] = await Promise.all([
      counts(env.DB, sampleOnly),
      leaderboard(env.DB, sampleOnly),
    ]);
    return htmlResponse(
      leaderboardPage({
        uploaded: data.board.uploaded,
        mock: data.board.mock,
        banner: collectionHonesty(stats),
        truncated: data.truncated,
        mockRuns: stats.mockRuns,
        sampleRuns: stats.sampleRuns,
        sampleBoard: sampleOnly,
      }),
    );
  }
  if (path === "/compare") return compareResponse(env, url, false, sampleOnly);
  const runPageMatch = /^\/runs\/([^/]+)$/.exec(path);
  if (runPageMatch?.[1]) return runResponse(env, runPageMatch[1], false, sampleOnly);
  const taskPageMatch = /^\/tasks\/([^/]+)$/.exec(path);
  if (taskPageMatch?.[1]) return taskResponse(env, taskPageMatch[1], false, sampleOnly);
  return htmlResponse(messagePage("Not found", "That page is not on this dashboard.", ""), 404);
}

function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function badId(message: string, asJson: boolean): Response {
  return asJson
    ? json({ ok: false, error: { code: "bad_id", message } }, 400)
    : htmlResponse(messagePage("Bad id", message, ""), 400);
}

async function runResponse(
  env: Env,
  id: string,
  asJson: boolean,
  sampleOnly: boolean,
): Promise<Response> {
  if (!RUN_ID.test(id)) return badId("Run id must be a UUID", asJson);
  const run = await getRun(env.DB, id, sampleOnly);
  if (!run) {
    return asJson
      ? json({ ok: false, error: { code: "not_found", message: "Run not found" } }, 404)
      : htmlResponse(messagePage("Run not found", "No stored run uses that id.", ""), 404);
  }
  const results = await resultsForRun(env.DB, id, sampleOnly);
  if (asJson) return json({ ok: true, data: { run, results } });
  return htmlResponse(runPage(run, results));
}

async function taskResponse(
  env: Env,
  id: string,
  asJson: boolean,
  sampleOnly: boolean,
): Promise<Response> {
  const taskId = safeDecode(id);
  if (!taskId || !TASK_ID.test(taskId)) return badId("Task id is not valid", asJson);
  const rows = await resultsForTask(env.DB, taskId, sampleOnly);
  if (asJson) return json({ ok: true, data: rows });
  return htmlResponse(taskPage(taskId, rows));
}

async function sampleComparison(env: Env, sampleOnly: boolean): Promise<RunComparison | null> {
  try {
    return await compareStored(env.DB, SAMPLE_BASELINE_ID, SAMPLE_CANDIDATE_ID, sampleOnly);
  } catch (error) {
    if (error instanceof StoreError) return null;
    throw error;
  }
}

async function compareResponse(
  env: Env,
  url: URL,
  asJson: boolean,
  sampleOnly: boolean,
): Promise<Response> {
  let base = url.searchParams.get("base");
  let candidate = url.searchParams.get("candidate");
  if (!asJson && !base && !candidate) {
    base = SAMPLE_BASELINE_ID;
    candidate = SAMPLE_CANDIDATE_ID;
  }
  if (!base || !candidate) {
    if (asJson)
      return json(
        { ok: false, error: { code: "bad_query", message: "base and candidate are required" } },
        400,
      );
    const runs = await listRuns(env.DB, sampleOnly);
    return htmlResponse(
      comparePage({
        runs,
        baseId: base,
        candidateId: candidate,
        comparison: null,
        sampleBoard: sampleOnly,
      }),
    );
  }
  if (!RUN_ID.test(base) || !RUN_ID.test(candidate)) return badId("Run ids must be UUIDs", asJson);
  try {
    const comparison = await compareStored(env.DB, base, candidate, sampleOnly);
    if (asJson) return json({ ok: true, data: comparison });
    const runs = await listRuns(env.DB, sampleOnly);
    return htmlResponse(
      comparePage({
        runs,
        baseId: base,
        candidateId: candidate,
        comparison,
        sampleBoard: sampleOnly,
      }),
    );
  } catch (error) {
    if (error instanceof StoreError && error.message === SAMPLE_UNAVAILABLE) {
      if (asJson)
        return json(
          { ok: false, error: { code: "unavailable", message: SAMPLE_UNAVAILABLE } },
          503,
        );
      return htmlResponse(messagePage("Unavailable", SAMPLE_UNAVAILABLE, ""), 503);
    }
    throw error;
  }
}

export default {
  async fetch(request, env): Promise<Response> {
    const response = await handle(request, env);
    console.log(
      JSON.stringify({
        message: "request",
        method: request.method,
        path: new URL(request.url).pathname,
        status: response.status,
      }),
    );
    return response;
  },
} satisfies ExportedHandler<Env>;
