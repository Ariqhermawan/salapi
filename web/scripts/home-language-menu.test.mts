import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { accountParityCopy } from "../lib/i18n/account-parity.ts";
import { homeCopy } from "../lib/i18n/revamp-home.ts";
import { LOCALES, type Locale } from "../lib/i18n/config.ts";

// K8: Home's language pill and its list, drawn open, as a plain element tree (hooks stubbed: the list is open).
const code = ts.transpileModule(readFileSync(new URL("../components/HomeLanguageMenu.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
type Node = { type: unknown; props: Record<string, unknown> };

function draw(locale: Locale) {
  const picked: Locale[] = [];
  const exported = {} as { default: () => Node; HOME_LANGUAGES: readonly { code: Locale }[] };
  const jsx = (type: unknown, props: Record<string, unknown>) => ({ type, props });
  runInNewContext(code, { exports: exported, require(name: string) {
    if (name === "react") return { useState: () => [true, () => {}], useRef: () => ({ current: null }), useEffect() {} };
    if (name === "react/jsx-runtime") return { jsx, jsxs: jsx, Fragment: "Fragment" };
    if (name === "@remixicon/react") return new Proxy({}, { get: () => () => null });
    if (name === "@/components/I18nProvider") return { useT: () => ({ locale, setLocale: (next: Locale) => picked.push(next) }) };
    if (name === "@/lib/i18n/account-parity") return { accountParityCopy };
    if (name === "@/lib/i18n/revamp-home") return { homeCopy };
    if (name === "./HomeLanguageMenu.module.css") return { default: new Proxy({}, { get: (_target, key) => String(key) }) };
    throw new Error(`Unexpected dependency: ${name}`);
  } });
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
