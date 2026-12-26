import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest, NextResponse } from "next/server.js";
import { appRequire } from "./app-require.ts";

// Run the actual proxy with an explicit local/no-auth fixture. Never contacts a
// provider or starts a server. Check response and renderer CSP remain identical.
type Response = { headers: Headers; request: { headers: Headers } };
function loadProxy(url: string, mode = "production", googleClientId = "", auth?: { refreshes: number }, env: Record<string, string> = {}) {
  return appRequire({ globals: { process: { env: { NODE_ENV: mode, ...env } } }, stubs: {
    "next/server": { NextResponse: { next: (options?: { request: { headers: Headers } }) => ({ headers: new Headers(), ...options }) } },
    "@supabase/ssr": { createServerClient: () => {
      if (!auth) throw new Error("Unexpected provider access");
      // The proxy refreshes the session with getClaims (local JWT check with the cached signing keys); never getUser.
      return { auth: { getClaims: async () => { auth.refreshes++; return { data: null, error: null }; }, getUser: () => { throw new Error("The proxy must not call getUser"); } } };
    } },
    "@/lib/supabase/env": { SUPABASE_URL: url, SUPABASE_ANON: "", supabaseConfigured: () => !!auth },
    "@/lib/local-preview": { isLocalPreview: !auth },
    "@/lib/passkey-wallet": { passkeyWalletHostRoute: () => "pass", passkeyWalletOrigins: () => ({ wallet: "https://wallet.salapi.app", app: "https://salapi.app" }) },
    "@/lib/auth/google-identity": { googleWebClientId: () => googleClientId },
  } })<{ proxy(request: unknown): Promise<Response> }>("@/proxy").proxy;
}
const request = (path = "/settings", host?: string, cookies: Record<string, string> = {}) => ({
  nextUrl: { pathname: path }, headers: new Headers(host ? { host } : {}),
  cookies: { get: (name: string) => name in cookies ? { name, value: cookies[name] } : undefined, set: (name: string, value: string) => { cookies = { ...cookies, [name]: value }; } },
});

test("avatar CSP permits only Google image domains and the configured storage origin", async () => {
  const response = await loadProxy("https://project-id.supabase.co/storage/v1?ignored=yes")(request());
  const csp = response.headers.get("Content-Security-Policy")!;
  assert.equal(response.request.headers.get("Content-Security-Policy"), csp);
  const image = csp.split("; ").find(source => source.startsWith("img-src"))!;
  assert.equal(image, "img-src 'self' data: blob: https://googleusercontent.com https://*.googleusercontent.com https://project-id.supabase.co");
  assert.doesNotMatch(image, /https:\/\/\*\.supabase|ignored|storage\/v1|\bhttps:\s/);
  assert.match(csp, /script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  assert.doesNotMatch(csp.split("; ").find(source => source.startsWith("script-src"))!, /unsafe-inline|unsafe-eval/);
  assert.match(csp, /frame-ancestors 'self'/);
  // Cause and proof videos play from Storage; Create previews a picked video from a blob: URL (default-src blocked both).
  assert.equal(csp.split("; ").find(source => source.startsWith("media-src")), "media-src 'self' blob: https://project-id.supabase.co");
});

test("the identity check runs on Didit's own page: Verify identity opens no camera, frames nobody and calls no outside provider", async () => {
  const proxy = loadProxy("https://project-id.supabase.co");
  const home = await proxy(request("/settings"));
  assert.equal(home.headers.get("Permissions-Policy"), "camera=(), microphone=(), geolocation=()");
  assert.match(home.headers.get("Content-Security-Policy")!, /frame-src 'none'/);
  const kyc = await proxy(request("/you/kyc-tier"));
  assert.equal(kyc.headers.get("Permissions-Policy"), home.headers.get("Permissions-Policy"));
  const csp = kyc.headers.get("Content-Security-Policy")!, plain = (value: string) => value.replace(/'nonce-[^']+'/g, "'nonce'");
  assert.equal(plain(csp), plain(home.headers.get("Content-Security-Policy")!));
  assert.doesNotMatch(csp, /sumsub|didit/);
  assert.equal(kyc.request.headers.get("Content-Security-Policy"), csp);
});

test("the camera opens for Salapi itself on a Cause v5 withdraw page only", async () => {
  const proxy = loadProxy("https://project-id.supabase.co");
  const policy = async (path: string) => (await proxy(request(path))).headers.get("Permissions-Policy");
  assert.equal(await policy("/manage/v5-12/withdraw"), "camera=(self), microphone=(), geolocation=()");
  for (const path of ["/manage/v5-12", "/manage/v5-12/withdraw/more", "/manage/v3-12/withdraw", "/manage/v5-x/withdraw", "/cause/v5-12"])
    assert.equal(await policy(path), "camera=(), microphone=(), geolocation=()", path);
});

for (const url of ["", "not a URL", "http://project.supabase.co", "http://127.0.0.1:55421", "data:text/html,test", "https://user:pass@project.supabase.co"]) {
  test("avatar CSP excludes invalid or insecure storage configuration " + JSON.stringify(url), async () => {
    const response = await loadProxy(url)(request());
    const image = response.headers.get("Content-Security-Policy")!.split("; ").find(source => source.startsWith("img-src"))!;
    assert.equal(image, "img-src 'self' data: blob: https://googleusercontent.com https://*.googleusercontent.com");
  });
}

test("local Auth and Storage are available at the configured loopback port in development", async () => {
  const origin = "http://127.0.0.1:55421";
  const csp = (await loadProxy(origin, "development")(request())).headers.get("Content-Security-Policy")!;
  for (const directive of ["connect-src", "img-src"]) {
    assert.ok(csp.split("; ").find(source => source.startsWith(directive))!.split(" ").includes(origin));
  }
  const remote = (await loadProxy("http://project.supabase.co", "development")(request())).headers.get("Content-Security-Policy")!;
  assert.ok(!remote.includes("http://project.supabase.co"));
});

test("nonce stays request-specific and development eval does not leak into production", async () => {
  const proxy = loadProxy("https://storage.example.com");
  const first = await proxy(request());
  const second = await proxy(request());
  assert.notEqual(first.request.headers.get("x-nonce"), second.request.headers.get("x-nonce"));
  const dev = await loadProxy("", "development")(request());
  assert.match(dev.headers.get("Content-Security-Policy")!, /'unsafe-eval'/);
});

test("static landing, asset and API routes retain their prior CSP exclusions", async () => {
  const proxy = loadProxy("https://project.supabase.co");
  for (const path of ["/landing", "/landing/privacy", "/circles/face-1.png", "/api/status"]) {
    assert.equal((await proxy(request(path))).headers.get("Content-Security-Policy"), null);
  }
  assert.ok((await proxy(request("/circles/tino-relief"))).headers.get("Content-Security-Policy"));
});

test("public account photos skip the session refresh and the CSP: no Auth round trip in front of an avatar", async () => {
  const auth = { refreshes: 0 };
  const proxy = loadProxy("https://project.supabase.co", "production", "", auth);
  const wallet = `G${"A".repeat(55)}`;
  for (const path of [`/api/public/account-photo/${wallet}`, "/api/public/account-photo/rina_p", "/api/public/account-photos"]) {
    const response = await proxy(request(path));
    assert.equal(response.headers.get("Content-Security-Policy"), null, path);
  }
  assert.equal(auth.refreshes, 0);
  // App pages and private APIs still refresh the session, including look-alike paths.
  for (const path of ["/settings", "/causes", "/cause/v3-4", "/api/publicx", "/api/account/photo.png", "/apiary.png/x"]) await proxy(request(path));
  assert.equal(auth.refreshes, 6);
});

test("public guest APIs and static files skip the session refresh; their CSP handling is unchanged", async () => {
  const auth = { refreshes: 0 };
  const proxy = loadProxy("https://project.supabase.co", "production", "", auth);
  for (const path of ["/api/public/cause-campaign-v3/catalog", "/api/public/cause-campaign-v1/catalog", "/api/public/campaigns",
    "/api/public/account-photosx", "/circles/generated/tino-relief.png", "/home-card-pattern.webp", "/fonts/x.woff2"]) {
    const response = await proxy(request(path));
    assert.equal(response.headers.get("Content-Security-Policy"), null, path);
  }
  assert.equal(auth.refreshes, 0);
  // An app page still gets its nonce CSP and its session refresh.
  const page = await proxy(request("/app"));
  assert.match(page.headers.get("Content-Security-Policy")!, /script-src 'self' 'nonce-/);
  assert.equal(auth.refreshes, 1);
});

const GOOGLE_CLIENT = "123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com";
const directive = (csp: string, name: string) => csp.split("; ").find(source => source.startsWith(name + " "))!;

test("on-page Google sign-in adds exactly the GIS sources and popup-safe COOP to every app page", async () => {
  const proxy = loadProxy("https://project-id.supabase.co", "production", GOOGLE_CLIENT);
  // Soft navigation keeps the first document's CSP, so Sign in opened from any page needs these sources too.
  for (const path of ["/signin", "/app", "/", "/you", "/settings", "/send", "/causes", "/learn"]) {
    const response = await proxy(request(path));
    const csp = response.headers.get("Content-Security-Policy")!;
    assert.equal(response.request.headers.get("Content-Security-Policy"), csp);
    assert.match(directive(csp, "script-src"), /^script-src 'self' 'nonce-[^']+' 'strict-dynamic' https:\/\/accounts\.google\.com\/gsi\/client$/);
    assert.equal(directive(csp, "frame-src"), "frame-src https://accounts.google.com/gsi/");
    assert.equal(directive(csp, "style-src"), "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style");
    assert.equal(directive(csp, "connect-src"), "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.stellar.org https://stellar.expert https://accounts.google.com/gsi/");
    // Nothing else loosens: framing, defaults, images and forms are today's.
    for (const unchanged of ["default-src 'self'", "frame-ancestors 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) assert.ok(csp.split("; ").includes(unchanged), unchanged);
    assert.equal(directive(csp, "img-src"), "img-src 'self' data: blob: https://googleusercontent.com https://*.googleusercontent.com https://project-id.supabase.co");
    assert.doesNotMatch(csp, /unsafe-eval|accounts\.google\.com(?!\/gsi\/)/);
    assert.equal(response.headers.get("Cross-Origin-Opener-Policy"), "same-origin-allow-popups");
  }
  // Salapi's own Google popup returns to /auth/google/callback, which holds the ID token for a moment: the same policy
  // and the same COOP, so it never shares a browsing context group with whoever opened Google.
  const callback = await proxy(request("/auth/google/callback"));
  assert.equal(callback.headers.get("Content-Security-Policy"), callback.request.headers.get("Content-Security-Policy"));
  assert.match(directive(callback.headers.get("Content-Security-Policy")!, "script-src"), /^script-src 'self' 'nonce-[^']+' 'strict-dynamic' https:\/\/accounts\.google\.com\/gsi\/client$/);
  assert.equal(callback.headers.get("Cross-Origin-Opener-Policy"), "same-origin-allow-popups");
  // Unset, no page gets any Google source or COOP.
  const off = loadProxy("https://project-id.supabase.co", "production");
  for (const path of ["/signin", "/app", "/you", "/you/kyc-tier"]) {
    const response = await off(request(path));
    assert.doesNotMatch(response.headers.get("Content-Security-Policy")!, /accounts\.google\.com/, path);
    assert.equal(response.headers.get("Cross-Origin-Opener-Policy"), null, path);
  }
  // The admin host keeps the redirect flow, so its sign-in gets no Google sources.
  const admin = await proxy(request("/signin", "admin.salapi.app"));
  assert.doesNotMatch(admin.headers.get("Content-Security-Policy")!, /accounts\.google\.com/);
  assert.equal(admin.headers.get("Cross-Origin-Opener-Policy"), null);
});

test("the Google sign-in E2E harness gets production's Google headers on dev and CI servers only", async () => {
  const harness = { salapi_e2e_google: "1" };
  for (const proxy of [loadProxy("https://project-id.supabase.co", "development"), loadProxy("https://project-id.supabase.co", "production", "", undefined, { SALAPI_E2E_HARNESS: "1" })]) {
    for (const path of ["/signin", "/auth/google/callback", "/terms"]) {
      const response = await proxy(request(path, undefined, harness));
      assert.equal(response.headers.get("Cross-Origin-Opener-Policy"), "same-origin-allow-popups", path);
      assert.match(directive(response.headers.get("Content-Security-Policy")!, "script-src"), / https:\/\/accounts\.google\.com\/gsi\/client(?: 'unsafe-eval')?$/, path);
    }
    // Without the cookie, or on the admin host, nothing changes.
    assert.equal((await proxy(request("/signin"))).headers.get("Cross-Origin-Opener-Policy"), null);
    assert.equal((await proxy(request("/signin", undefined, { salapi_e2e_google: "0" }))).headers.get("Cross-Origin-Opener-Policy"), null);
    assert.equal((await proxy(request("/signin", "admin.salapi.app", harness))).headers.get("Cross-Origin-Opener-Policy"), null);
  }
  // Production: the cookie alone does nothing.
  const production = await loadProxy("https://project-id.supabase.co", "production")(request("/signin", undefined, harness));
  assert.equal(production.headers.get("Cross-Origin-Opener-Policy"), null);
  assert.doesNotMatch(production.headers.get("Content-Security-Policy")!, /accounts\.google\.com/);
});

test("without a Google Web client id every page keeps today's policy and no COOP", async () => {
  const proxy = loadProxy("https://project-id.supabase.co");
  for (const path of ["/signin", "/app", "/", "/settings"]) {
    const response = await proxy(request(path));
    const csp = response.headers.get("Content-Security-Policy")!;
    assert.doesNotMatch(csp, /accounts\.google\.com/, path);
    assert.equal(directive(csp, "frame-src"), "frame-src 'none'");
    assert.equal(directive(csp, "connect-src"), "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.stellar.org https://stellar.expert");
    assert.equal(response.headers.get("Cross-Origin-Opener-Policy"), null);
  }
});

test("the web version alone may frame the app's own pages (Quick donate); everyone else keeps frame-src 'none'", async () => {
  const proxy = loadProxy("https://project-id.supabase.co");
  const web = { salapi_view: "web" };
  assert.equal(directive((await proxy(request("/app", undefined, web))).headers.get("Content-Security-Policy")!, "frame-src"), "frame-src 'self'");
  assert.equal(directive((await proxy(request("/app", undefined, { salapi_view: "phone" }))).headers.get("Content-Security-Policy")!, "frame-src"), "frame-src 'none'");
  const google = loadProxy("https://project-id.supabase.co", "production", "123.apps.googleusercontent.com");
  assert.equal(directive((await google(request("/signin", undefined, web))).headers.get("Content-Security-Policy")!, "frame-src"), "frame-src 'self' https://accounts.google.com/gsi/");
});

// 26 Dec 2026: the admin host's Sign in was the phone's screen in a frame on a computer. Nothing sets the web version's
// cookie there, so the proxy says it to the page: for that one page, on a computer, and never to the browser or the CSP.
test("the admin host's Sign in is the web version on a computer and the phone's screen on a phone", async () => {
  const { proxy } = appRequire({ globals: { process: { env: { NODE_ENV: "production" } } }, stubs: {
    "next/server": { NextResponse },
    "@/lib/supabase/env": { SUPABASE_URL: "https://project-id.supabase.co", SUPABASE_ANON: "", supabaseConfigured: () => false },
    "@/lib/local-preview": { isLocalPreview: true },
    "@/lib/auth/google-identity": { googleWebClientId: () => "" },
  } })<{ proxy(request: NextRequest): Promise<NextResponse> }>("@/proxy");
  const computer = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0.0.0 Safari/537.36";
  const phone = "Mozilla/5.0 (Linux; Android 16) Chrome/143.0.0.0 Mobile Safari/537.36";
  const page = async (url: string, agent: string, kept?: string) => {
    const response = await proxy(new NextRequest(url, { headers: { host: new URL(url).host, "user-agent": agent } }));
    assert.equal(response.cookies.get("salapi_view")?.value, kept, url);
    assert.equal(directive(response.headers.get("Content-Security-Policy")!, "frame-src"), kept ? "frame-src 'self'" : "frame-src 'none'", url);
    return response.headers.get("x-middleware-request-cookie") ?? "";
  };
  assert.match(await page("https://admin.salapi.app/signin?next=%2F", computer), /salapi_view=web/);
  assert.doesNotMatch(await page("https://admin.salapi.app/signin?next=%2F", phone), /salapi_view/);
  assert.doesNotMatch(await page("https://admin.salapi.app/signin?next=%2F", "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Version/26.0 Mobile/15E148 Safari/604.1"), /salapi_view/);
  assert.doesNotMatch(await page("https://admin.salapi.app/", computer), /salapi_view/);
  assert.doesNotMatch(await page("https://salapi.app/signin?next=%2F", computer), /salapi_view/);
  // The settlement page is reached by a link too. From it people go on into the app, so there the browser keeps the look.
  assert.match(await page("https://salapi.app/sprint-2/settlement?id=1", computer, "web"), /salapi_view=web/);
  assert.doesNotMatch(await page("https://salapi.app/sprint-2/settlement?id=1", phone), /salapi_view/);
  // A picture public/ does not have draws the app's "not found" page there, which must not run; the app host is as before.
  const file = async (host: string) => (await proxy(new NextRequest(`https://${host}/illustrations/missing.png`, { headers: { host } }))).headers.get("Content-Security-Policy");
  assert.equal(await file("admin.salapi.app"), "default-src 'none'; sandbox");
  assert.equal(await file("salapi.app"), null);
});

// 22 Dec 2026: a shared cause link opened in English on every phone. The proxy gives a visitor who never chose a language
// their phone's: in the request the page renders from (the first HTML), and as a cookie the browser keeps.
test("a first visit gets the phone's language; a choice, another host and a file never change", async () => {
  const { proxy } = appRequire({ globals: { process: { env: { NODE_ENV: "production" } } }, stubs: {
    "next/server": { NextResponse },
    "@/lib/supabase/env": { SUPABASE_URL: "https://project-id.supabase.co", SUPABASE_ANON: "", supabaseConfigured: () => false },
    "@/lib/local-preview": { isLocalPreview: true },
    "@/lib/auth/google-identity": { googleWebClientId: () => "" },
  } })<{ proxy(request: NextRequest): Promise<NextResponse> }>("@/proxy");
  const visit = async (acceptLanguage: string | null, cookie = "", url = "https://salapi.app/cause/v3-14") => {
    const headers = new Headers({ host: new URL(url).host });
    if (acceptLanguage !== null) headers.set("accept-language", acceptLanguage);
    if (cookie) headers.set("cookie", cookie);
    const response = await proxy(new NextRequest(url, { headers }));
    return { page: response.headers.get("x-middleware-request-cookie") ?? "", kept: response.cookies.get("salapi_locale") };
  };
  for (const [header, locale] of [["id-ID,id;q=0.9,en;q=0.8", "id"], ["in-ID", "id"], ["fil-PH,fil;q=0.9", "tl"], ["tl", "tl"], ["vi-VN,vi;q=0.9", "vi"], ["ID", "id"]]) {
    const first = await visit(header, "salapi_theme=dark");
    assert.match(first.page, new RegExp(`(?:^|; )salapi_locale=${locale}(?:;|$)`), header);
    assert.match(first.page, /salapi_theme=dark/, "the other cookies stay");
    assert.equal(first.kept?.value, locale, header);
    assert.equal(first.kept?.path, "/");
    assert.equal(first.kept?.maxAge, 31536000);
    assert.ok(!first.kept?.httpOnly, "I18nProvider reads it in the browser");
  }
  // English first (many Filipino phones), a language the app does not have, or no header: English as before, no cookie.
  for (const header of ["en-PH,fil;q=0.9", "en-US,en;q=0.9", "ja-JP", "idx", "*", "", null]) assert.equal((await visit(header)).kept, undefined, String(header));
  // The language someone chose always wins, whatever the phone says; an unknown value is no choice.
  for (const chosen of ["en", "id", "tl", "vi"]) {
    const again = await visit("vi-VN", `salapi_locale=${chosen}`);
    assert.equal(again.kept, undefined);
    assert.equal(again.page, `salapi_locale=${chosen}`);
  }
  assert.equal((await visit("id-ID", "salapi_locale=xx")).kept?.value, "id");
  for (const url of ["https://admin.salapi.app/", "https://admin.salapi.app/signin", "https://wallet.salapi.app/", "https://wallet.salapi.app/sign",
    "https://salapi.app/landing", "https://salapi.app/api/market-prices", "https://salapi.app/icon-512.png"])
    assert.equal((await visit("id-ID", "", url)).kept, undefined, url);
});

// A signed-in person whose session is refreshed on this request: the proxy rebuilds the response for the new tokens, and the
// language has to survive that rebuild, in the page's request and in the browser.
test("a signed-in first visit keeps both the refreshed session and the phone's language", async () => {
  type Jar = { cookies: { getAll(): unknown[]; setAll(cookies: { name: string; value: string; options: object }[], headers: Record<string, string>): void } };
  const { proxy } = appRequire({ globals: { process: { env: { NODE_ENV: "production" } } }, stubs: {
    "next/server": { NextResponse },
    "@supabase/ssr": { createServerClient: (_url: string, _key: string, { cookies }: Jar) => ({ auth: { async getClaims() {
      cookies.setAll([{ name: "sb-project-id-auth-token", value: "fresh", options: { path: "/" } }], { "Cache-Control": "private, no-store" });
    } } }) },
    "@/lib/supabase/env": { SUPABASE_URL: "https://project-id.supabase.co", SUPABASE_ANON: "", supabaseConfigured: () => true },
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/auth/google-identity": { googleWebClientId: () => "" },
  } })<{ proxy(request: NextRequest): Promise<NextResponse> }>("@/proxy");
  const visit = async (cookie: string) => {
    const response = await proxy(new NextRequest("https://salapi.app/cause/v3-14", { headers: new Headers({ host: "salapi.app", "accept-language": "id-ID,id;q=0.9", cookie }) }));
    return { page: response.headers.get("x-middleware-request-cookie") ?? "", cookies: response.cookies };
  };
  const first = await visit("sb-project-id-auth-token=old");
  assert.match(first.page, /sb-project-id-auth-token=fresh/);
  assert.match(first.page, /salapi_locale=id/);
  assert.equal(first.cookies.get("sb-project-id-auth-token")?.value, "fresh");
  assert.equal(first.cookies.get("salapi_locale")?.value, "id");
  const chosen = await visit("sb-project-id-auth-token=old; salapi_locale=en");
  assert.match(chosen.page, /salapi_locale=en/);
  assert.equal(chosen.cookies.get("salapi_locale"), undefined, "the language they chose is not touched");
});
