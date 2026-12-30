/**
 * The address people reach this DevForge at. Assistants sign in through it, so it
 * is configured and never taken from a request, whose Host header anyone can
 * write. Render sets RENDER_EXTERNAL_URL itself. Without either, assistants can
 * only connect with an access key.
 */
export function readPublicOrigin(
  variables: Record<string, string | undefined>,
): string | undefined {
  const value = variables.PUBLIC_ORIGIN?.trim() || variables.RENDER_EXTERNAL_URL?.trim();
  if (!value) return undefined;

  const problem = new Error(
    "PUBLIC_ORIGIN must be an https address without a path, such as https://devforge.example (http only for localhost).",
  );
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw problem;
  }
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocal)) throw problem;
  if (url.href !== `${url.origin}/`) throw problem;
  return url.origin;
}
