import { NextResponse, type NextRequest } from "next/server";
import { WEB_VIEW_COOKIE, WEB_VIEW_MAX_AGE, webViewTarget } from "@/lib/web-view";

/** /web turns the web version on and opens Home (or the landing link's screen, `?screen=`); /web?version=phone turns it
 *  off and opens the landing's phone page (lib/web-view.ts). */
export function GET(request: NextRequest) {
  const phone = request.nextUrl.searchParams.get("version") === "phone";
  const response = NextResponse.redirect(new URL(webViewTarget(request.nextUrl.search), request.url), 303);
  response.headers.set("Cache-Control", "no-store");
  if (phone) response.cookies.delete(WEB_VIEW_COOKIE);
  else response.cookies.set(WEB_VIEW_COOKIE, "web", { path: "/", maxAge: WEB_VIEW_MAX_AGE, sameSite: "lax", secure: request.nextUrl.protocol === "https:" });
  return response;
}


