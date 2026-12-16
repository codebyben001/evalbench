export function formatCsv(rows) {
  return rows
    .map((row) => row.map((value) => (value == null ? "" : String(value))).join(","))
    .join("\r\n");
}
