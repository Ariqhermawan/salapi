import test from "node:test";
import assert from "node:assert/strict";
import { accountParityCopy } from "../lib/i18n/account-parity.ts";
import { homeCopy } from "../lib/i18n/revamp-home.ts";
import { LOCALES, type Locale } from "../lib/i18n/config.ts";
import { appRequire } from "./app-require.ts";

// K8: Home's language pill and its list, drawn open, as a plain element tree (hooks stubbed: the list is open).
type Node = { type: unknown; props: Record<string, unknown> };

function draw(locale: Locale) {
  const picked: Locale[] = [];
  const jsx = (type: unknown, props: Record<string, unknown>) => ({ type, props });
  const exported = appRequire({ stubs: {
    react: { useState: () => [true, () => {}] },
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
    "@remixicon/react": new Proxy({}, { get: () => () => null }),
    "@/components/I18nProvider": { useT: () => ({ locale, setLocale: (next: Locale) => picked.push(next) }) },
  } })<{ default: () => Node; HOME_LANGUAGES: readonly { code: Locale }[] }>("@/components/HomeLanguageMenu");
  const nodes = (root: unknown): Node[] => {
    if (!root || typeof root !== "object") return [];
    if (Array.isArray(root)) return root.flatMap(nodes);
    const node = root as Node;
    if (typeof node.type === "function" && (node.type as { name: string }).name === "Flag") return [node];
    return node.props ? [node, ...nodes(node.props.children)] : [];
  };
  const text = (root: unknown): string => typeof root === "string" ? root : Array.isArray(root) ? root.map(text).join("")
    : root && typeof root === "object" && (root as Node).props && typeof (root as Node).type !== "function" ? text((root as Node).props.children) : "";
  const all = nodes(exported.default());
  return { all, text, picked, languages: exported.HOME_LANGUAGES };
}

test("K8: the list holds the four app languages in the board's order, the current one checked, each pick the app's own setLocale", () => {
  for (const locale of LOCALES) {
    const { all, text, picked, languages } = draw(locale);
    assert.deepEqual([...languages.map(language => language.code)].sort(), [...LOCALES].sort(), "every app language, no other");
    const options = all.filter(node => node.props.role === "menuitemradio");
    assert.deepEqual(options.map(option => text(option.props.children)), ["English", "Bahasa Indonesia", "Filipino", "Tiếng Việt"]);
    assert.deepEqual(options.filter(option => option.props["aria-checked"]).map(option => text(option.props.children)),
      [{ en: "English", id: "Bahasa Indonesia", tl: "Filipino", vi: "Tiếng Việt" }[locale]]);
    const pill = all.find(node => node.props["data-testid"] === "home-language")!;
    assert.equal(text(pill.props.children), { en: "EN", id: "ID", tl: "PH", vi: "VN" }[locale]);
    assert.equal(pill.props["aria-expanded"], true);
    const menu = all.find(node => node.props.role === "menu")!;
    assert.equal(menu.props["aria-label"], accountParityCopy(locale).language);
    assert.match(text(menu.props.children), new RegExp(homeCopy(locale, "Same switch as the landing page. Also in Settings.").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    for (const option of options) (option.props.onClick as () => void)();
    assert.deepEqual(picked, ["en", "id", "tl", "vi"]);
  }
});
