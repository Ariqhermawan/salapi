import { existsSync, readFileSync } from "node:fs";
import type { Page } from "@playwright/test";

/** A signed-in account for Settings and You where no account can be signed in: their one read (app/you-read-actions.ts) is
 *  answered here. Without Supabase there is no email, so no photo pencil and no Joined line either. */
export async function signedInYou(page: Page, handle = "rina_p") {
  const parts = { handle: { ok: true, handle }, wallet: { address: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y" },
    counts: { ownerId: "e2e-owner", causes: 1, saved: 3 }, profile: null, tabs: null, owned: null };
  const rows = Object.entries(parts), body = [`0:{"a":"$@1","f":"","i":false}`, `1:{${rows.map(([key], index) => `"${key}":"$@${index + 2}"`).join(",")}}`,
    ...rows.map(([, value], index) => `${index + 2}:${JSON.stringify(value)}`)].join("\n");
  await page.route("**/*", route => {
    const id = route.request().headers()["next-action"];
    if (!id) return route.fallback();
    const manifest = [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(existsSync)!;
    const names = JSON.parse(readFileSync(manifest, "utf8")).node as Record<string, { exportedName: string }>;
    return names[id]?.exportedName === "youOverview" ? route.fulfill({ contentType: "text/x-component", body: `${body}\n` }) : route.fallback();
  });
}
