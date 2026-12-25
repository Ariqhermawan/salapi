// The app scrolls inside .sl-main, never the window (eslint.config.mjs windowScroll). The lines that got it wrong must
// fail the lint, and the ones that replaced them must pass.
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const eslint = new ESLint({ cwd: fileURLToPath(new URL("..", import.meta.url)) });
async function scrollFaults(filePath: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath });
  assert.equal(result.fatalErrorCount, 0, result.messages[0]?.message);
  return result.messages.filter(message => message.ruleId?.startsWith("no-restricted-") && message.message.includes(".sl-main")).length;
}

test("lint: the window's scroll is not the app's", async () => {
  // components/web/WebCauses.tsx until 25 Dec 2026: another category opened half way down.
  assert.equal(await scrollFaults("components/web/WebCauses.tsx", "export const up = (top: number) => scrollTo({ top: scrollY + top - 24 });"), 2);
  assert.equal(await scrollFaults("components/screens/DocsScreen.tsx", "export const up = () => window.scrollTo({ top: 0 });"), 1);
  assert.equal(await scrollFaults("hooks/useTop.ts", "export const at = () => window.pageYOffset;"), 1);
  assert.equal(await scrollFaults("components/web/WebCauses.tsx",
    'export const up = (node: Element) => node.closest(".sl-main")?.scrollTo({ top: 0, behavior: "instant" });'), 0);
});
