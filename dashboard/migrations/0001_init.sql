CREATE TABLE runs (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  agent TEXT NOT NULL,
  model TEXT,
  variant TEXT,
  is_mock INTEGER NOT NULL,
  is_sample INTEGER NOT NULL,
  suite TEXT NOT NULL,
  label TEXT,
  uploader_note TEXT,
  task_count INTEGER NOT NULL,
  passed_count INTEGER NOT NULL,
  mean_pass_rate REAL NOT NULL,
  mean_composite REAL NOT NULL,
  total_latency_ms INTEGER NOT NULL,
  total_cost_usd REAL,
  cost_unknown_count INTEGER NOT NULL,
  harness_version TEXT NOT NULL
);

CREATE TABLE task_results (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  task_title TEXT NOT NULL,
  passed INTEGER NOT NULL,
  pass_rate REAL NOT NULL,
  tests_passed INTEGER NOT NULL,
  tests_failed INTEGER NOT NULL,
  tests_total INTEGER NOT NULL,
  composite REAL NOT NULL,
  composite_basis TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  scoring_latency_ms INTEGER NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  cost_usd REAL,
  files_changed INTEGER NOT NULL,
  lines_added INTEGER NOT NULL,
  lines_removed INTEGER NOT NULL,
  patch TEXT NOT NULL,
  patch_truncated INTEGER NOT NULL,
  cases_json TEXT NOT NULL,
  rubric_json TEXT,
  instruction_sha256 TEXT NOT NULL,
  error TEXT,
  UNIQUE (run_id, task_id)
);

CREATE INDEX idx_task_results_task ON task_results (task_id);
CREATE INDEX idx_task_results_run ON task_results (run_id);
CREATE INDEX idx_runs_created ON runs (created_at);

CREATE TABLE upload_buckets (
  bucket TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
