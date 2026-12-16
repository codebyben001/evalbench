function escapeField(value) {
  const text = value == null ? "" : String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function formatCsv(rows) {
  return rows.map((row) => row.map(escapeField).join(",")).join("\r\n");
}
