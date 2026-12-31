// Historical deploy config writer. A cached id or a successful offline check must
// never authorize production. Do not read, overwrite or consume stale artifacts.
console.error("EvalBench deploy config generation is blocked pending a separate provider review.");
process.exitCode = 1;
