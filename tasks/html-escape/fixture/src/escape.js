export function escapeHtml(value) {
  return String(value).replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
