export function joinUrl(base: string, path: string): URL {
  const url = assertHttpUrl(base);
  const prefix = url.pathname.replace(/\/$/, "");
  url.pathname = `${prefix}/${path.replace(/^\//, "")}`;
  url.search = "";
  url.hash = "";
  return url;
}

export function assertHttpUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("adapter URL is not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("adapter URL must use http or https");
  }
  if (url.username !== "" || url.password !== "") {
    throw new Error("adapter URL must not embed credentials");
  }
  return url;
}

export async function readJsonResponse(
  response: Response,
  secrets: readonly string[],
  redactText: (text: string, secrets: readonly string[]) => string,
): Promise<unknown> {
  const body = await response.text();
  if (!response.ok) {
    throw new Error(
      redactText(`adapter request failed (${response.status}): ${body.slice(0, 500)}`, secrets),
    );
  }
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new Error("adapter returned non-json");
  }
}
