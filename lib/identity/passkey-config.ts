export const REMEMBERED_BROWSER_COOKIE = "sitetalent_remembered";
export const REMEMBERED_BROWSER_SECONDS = 30 * 24 * 60 * 60;
export const PASSKEY_ORIGIN = "https://sitetalent--sitetalent-b9bb5.asia-southeast1.hosted.app";
export function passkeyOrigin() {
  const configured = process.env.SITETALENT_AUTH_ORIGIN;
  const candidate = configured ?? PASSKEY_ORIGIN;
  try {
    const url = new URL(candidate);
    const synthetic = process.env.SITETALENT_OPS_TEST_MODE === "memory" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    return url.protocol === "https:" || (synthetic && url.protocol === "http:") ? url.origin : null;
  } catch { return null; }
}
