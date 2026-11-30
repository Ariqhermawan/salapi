import { readAdminAccess } from "@/lib/server/adminAccess";
import { hostHeaderName, isAdminHost } from "@/lib/admin-host";
import { readRequestBodyUpTo } from "@/lib/server/readRequestBodyUpTo";
import { privateHeaders } from "../../cause-reports/http";

const adminHeaders = { ...privateHeaders, "X-Robots-Tag": "noindex, nofollow" };
const accessStatus = { signin: 401, denied: 403, unavailable: 503 } as const;

export type Moderator = { userId: string };
export async function moderatorFor(request: Request): Promise<Moderator | Response> {
  if (!isAdminHost(hostHeaderName(request.headers.get("host"))))
    return Response.json({ ok: false, error: "Not found." }, { status: 404, headers: adminHeaders });
  const access = await readAdminAccess();
  if (access.status !== "admin") return Response.json({ ok: false, error: access.status === "signin" ? "Sign in to the admin panel." : access.status === "denied" ? "Moderator access is required." : "Moderator access is unavailable." }, {
    status: accessStatus[access.status], headers: adminHeaders,
  });
  return { userId: access.userId };
}

export function isModerator(value: Moderator | Response): value is Moderator {
  return !(value instanceof Response);
}

export function moderatorResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: adminHeaders });
}

export function sameOriginRequest(request: Request): boolean {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const localOrigin = process.env.NODE_ENV === "development" && url.hostname === "localhost" && url.protocol === "http:"
    && request.headers.get("host") === "admin.localhost:" + url.port && origin === "http://admin.localhost:" + url.port;
  return localOrigin || origin === url.origin;
}

export async function boundedJson(request: Request, maxBytes = 4096): Promise<unknown | null> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return null;
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > maxBytes) return null;
  try {
    const bytes = await readRequestBodyUpTo(request, maxBytes);
    if (bytes === null || bytes.length === 0) return null;
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch { return null; }
}
