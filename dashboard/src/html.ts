const RAW = Symbol("raw");

export type Html = { readonly [RAW]: string };

export function raw(value: string): Html {
  return { [RAW]: value };
}

function isHtml(value: unknown): value is Html {
  return typeof value === "object" && value !== null && RAW in value;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function text(value: unknown): string {
  if (typeof value === "string") return escapeHtml(value);
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return escapeHtml(String(value));
  }
  return "";
}

export function html(strings: TemplateStringsArray, ...values: unknown[]): Html {
  let output = "";
  strings.forEach((part, index) => {
    output += part;
    if (index >= values.length) return;
    const value = values[index];
    if (value === null || value === undefined) return;
    if (isHtml(value)) {
      output += value[RAW];
      return;
    }
    if (Array.isArray(value)) {
      output += value.map((item) => (isHtml(item) ? item[RAW] : text(item))).join("");
      return;
    }
    output += text(value);
  });
  return raw(output);
}

export const CSS = `
:root {
  color-scheme: dark;
  --bg: #0c0b10;
  --elev: #16151c;
  --elev-2: #1e1d26;
  --line: #2e2c38;
  --text: #f4f2f8;
  --muted: #a7a2b6;
  --faint: #746f84;
  --accent: #7c5cff;
  --accent-2: #d4cbff;
  --good: #7dcea0;
  --bad: #ff9b9b;
  --warn: #e6c56a;
  --sans: "Segoe UI", "Avenir Next", "Helvetica Neue", sans-serif;
  --mono: ui-monospace, "SFMono-Regular", "Cascadia Code", Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body {
  min-height: 100vh;
  background:
    radial-gradient(900px 420px at 10% -10%, rgba(124, 92, 255, 0.18), transparent 60%),
    var(--bg);
  color: var(--text);
  font: 16px/1.5 var(--sans);
}
a { color: var(--accent-2); text-decoration-thickness: 1px; text-underline-offset: 3px; }
a:hover { color: white; }
.skip {
  position: absolute; left: 12px; top: -40px; background: var(--accent); color: white;
  padding: 6px 10px; z-index: 2;
}
.skip:focus { top: 12px; }
.wrap { width: min(1080px, calc(100% - 32px)); margin: 0 auto; }
header.top {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 22px 0 18px; border-bottom: 1px solid var(--line);
}
.brand { display: flex; align-items: center; gap: 10px; color: var(--text); text-decoration: none; font-family: var(--mono); font-weight: 650; letter-spacing: -0.03em; }
.mark { width: 14px; height: 14px; background: var(--accent); border-radius: 3px; display: inline-block; }
nav { display: flex; gap: 16px; font-family: var(--mono); font-size: 13px; }
nav a { color: var(--muted); text-decoration: none; }
nav a[aria-current="page"], nav a:hover { color: var(--text); }
main { padding: 28px 0 64px; }
h1 { font-size: 34px; line-height: 1.15; letter-spacing: -0.04em; margin: 0 0 8px; }
h2 { font-size: 18px; margin: 28px 0 10px; letter-spacing: -0.02em; }
.lede { color: var(--muted); max-width: 68ch; margin: 0 0 20px; }
.banner {
  border: 1px solid var(--line); border-left: 3px solid var(--accent);
  background: rgba(124, 92, 255, 0.08); padding: 12px 14px; margin: 18px 0;
  color: var(--text); font-size: 14px;
}
.stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 18px 0; }
.stat { background: var(--elev); border: 1px solid var(--line); padding: 12px 14px; }
.stat b { display: block; font-family: var(--mono); font-size: 22px; font-weight: 600; }
.stat span { color: var(--faint); font-family: var(--mono); font-size: 12px; letter-spacing: 0.04em; text-transform: uppercase; }
.table-wrap { overflow-x: auto; border: 1px solid var(--line); }
table { width: 100%; border-collapse: collapse; font-size: 14px; }
caption { caption-side: bottom; text-align: left; padding: 8px 12px 10px; color: var(--muted); font-size: 13px; }
th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--line); vertical-align: top; }
th { color: var(--faint); font-family: var(--mono); font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; font-weight: 600; }
th[scope="row"] { text-transform: none; letter-spacing: 0; font-size: 14px; color: var(--text); font-weight: 500; }
tr:last-child th, tr:last-child td { border-bottom: 0; }
.num, code, .mono { font-family: var(--mono); }
.pass { color: var(--good); }
.fail { color: var(--bad); }
.badge { display: inline-block; border: 1px solid var(--line); padding: 1px 6px; margin-right: 4px; font-family: var(--mono); font-size: 11px; letter-spacing: 0.04em; text-transform: uppercase; color: var(--muted); }
.badge.mock { color: var(--warn); border-color: #5c5130; }
.badge.sample { color: var(--accent-2); border-color: #43386f; }
.note { color: var(--muted); font-size: 14px; }
pre {
  white-space: pre-wrap; word-break: break-word; background: var(--elev-2);
  border: 1px solid var(--line); padding: 12px; font-family: var(--mono); font-size: 12px; line-height: 1.45;
}
details { margin-top: 6px; }
summary { cursor: pointer; color: var(--accent-2); }
form { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; margin: 12px 0 18px; }
label { display: grid; gap: 4px; color: var(--muted); font-family: var(--mono); font-size: 12px; }
select, button {
  background: var(--elev); color: var(--text); border: 1px solid var(--line);
  padding: 8px 10px; font: 14px var(--mono);
}
button { background: var(--accent); border-color: transparent; color: white; cursor: pointer; }
footer {
  border-top: 1px solid var(--line); padding: 18px 0 28px; color: var(--faint);
  display: flex; gap: 16px; flex-wrap: wrap; font-family: var(--mono); font-size: 12px;
}
footer a { color: var(--muted); }
@media (max-width: 720px) {
  .stats { grid-template-columns: 1fr 1fr; }
  h1 { font-size: 28px; }
  header.top { align-items: flex-start; flex-direction: column; }
}
`;

export function page(options: { title: string; active: string; body: Html }): string {
  const nav = [
    ["/", "Overview"],
    ["/runs", "Runs"],
    ["/leaderboard", "Leaderboard"],
    ["/compare", "Compare"],
  ] as const;
  const links = nav.map(
    ([href, label]) =>
      html`<a href="${href}" ${options.active === href ? raw(' aria-current="page"') : raw("")}
        >${label}</a
      >`,
  );
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(options.title)} · evalbench</title>
<meta name="description" content="Evaluation harness for coding agents. The seeded runs are mock and scripted. No live model was scored.">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>${CSS}</style>
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
<div class="wrap">
<header class="top">
  <a class="brand" href="/"><span class="mark"></span>evalbench</a>
  <nav>${links.map((link) => link[RAW]).join("")}</nav>
</header>
<main id="content">${options.body[RAW]}</main>
<footer>
  <a href="https://codebyben.dev">codebyben.dev</a>
  <a href="https://github.com/benslamahassen/evalbench">source</a>
  <span>MIT</span>
</footer>
</div>
</body>
</html>`;
}

export const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#7C5CFF"/><path d="M9 23V9h6.2a4.2 4.2 0 0 1 0 8.4H9" fill="none" stroke="#fff" stroke-width="2.2"/></svg>`;
