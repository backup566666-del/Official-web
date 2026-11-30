// Same-origin reverse proxy for Firebase Auth helper routes (/__/auth/* and /__/firebase/*).
// Eliminates third-party storage blocks and mobile Chrome ERR_QUIC_PROTOCOL_ERROR failures against *.firebaseapp.com.
import firebaseConfig from "../../firebase-applet-config.json";

const UPSTREAM_AUTH_ORIGIN = `https://${firebaseConfig.authDomain}`;
const HOP_BY_HOP_HEADERS = new Set([
  "alt-svc",
  "connection",
  "content-encoding",
  "content-length",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

function isFirebaseHelperPath(pathname: string): boolean {
  return pathname.startsWith("/__/auth/") || pathname.startsWith("/__/firebase/");
}

function resolveProxyOrigin(
  request: Request,
  url: URL,
): { host: string; proto: string; origin: string } {
  const fwdHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const hostHeader = request.headers.get("host")?.trim();
  const rawHost =
    (fwdHost && /^[a-zA-Z0-9.:-]+$/.test(fwdHost) ? fwdHost : null) ||
    (hostHeader && /^[a-zA-Z0-9.:-]+$/.test(hostHeader) ? hostHeader : null) ||
    url.host;

  const fwdProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const isLocal = rawHost.startsWith("localhost") || rawHost.startsWith("127.0.0.1");
  const proto =
    fwdProto === "http" || fwdProto === "https"
      ? fwdProto
      : isLocal
        ? url.protocol.replace(":", "") || "http"
        : "https";

  return {
    host: rawHost,
    proto,
    origin: `${proto}://${rawHost}`,
  };
}

function normalizeProxySetCookie(cookieHeader: string): string {
  return cookieHeader.replace(/;\s*Domain=[^;]*/gi, "");
}

export async function handleFirebaseAuthProxyRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (!isFirebaseHelperPath(url.pathname)) {
    return null;
  }

  // Reject path traversal attempts.
  if (url.pathname.includes("..") || url.pathname.includes("\\")) {
    return new Response("Invalid auth helper path.", { status: 400 });
  }

  const proxy = resolveProxyOrigin(request, url);
  const upstreamUrl = `${UPSTREAM_AUTH_ORIGIN}${url.pathname}${url.search}`;
  const forwardHeaders = new Headers();

  for (const key of ["accept", "accept-language", "content-type", "cookie", "user-agent"]) {
    const val = request.headers.get(key);
    if (val) forwardHeaders.set(key, val);
  }
  forwardHeaders.set("host", firebaseConfig.authDomain);
  forwardHeaders.set("x-forwarded-host", proxy.host);
  forwardHeaders.set("x-forwarded-proto", proxy.proto);

  const method = request.method.toUpperCase();
  const hasBody = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
  const body = hasBody ? await request.arrayBuffer() : undefined;

  try {
    const upstreamRes = await fetch(upstreamUrl, {
      method,
      headers: forwardHeaders,
      ...(body && body.byteLength > 0 ? { body } : {}),
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });

    const responseHeaders = new Headers();
    upstreamRes.headers.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (HOP_BY_HOP_HEADERS.has(lower) || lower === "set-cookie") return;
      if (lower === "location" && value.startsWith(UPSTREAM_AUTH_ORIGIN)) {
        const rewritten = `${proxy.origin}${value.slice(UPSTREAM_AUTH_ORIGIN.length)}`;
        responseHeaders.set("location", rewritten);
        return;
      }
      responseHeaders.append(key, value);
    });

    const headersWithCookies = upstreamRes.headers as Headers & { getSetCookie?: () => string[] };
    const setCookies =
      typeof headersWithCookies.getSetCookie === "function"
        ? headersWithCookies.getSetCookie()
        : upstreamRes.headers.get("set-cookie")
          ? [upstreamRes.headers.get("set-cookie") as string]
          : [];
    for (const cookie of setCookies) {
      responseHeaders.append("set-cookie", normalizeProxySetCookie(cookie));
    }

    if (url.pathname === "/__/auth/handler" || url.pathname === "/__/auth/iframe") {
      responseHeaders.set("cache-control", "no-store");
    }

    const payload = method === "HEAD" ? null : await upstreamRes.arrayBuffer();
    return new Response(payload, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    console.error("Firebase auth proxy failed:", error);
    return new Response("Unable to reach Firebase authentication handler.", {
      status: 502,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    });
  }
}
