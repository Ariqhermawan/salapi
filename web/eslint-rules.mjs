// Mistakes Salapi made more than once, each turned into a rule instead of one more line in CLAUDE.md.
// eslint.config.mjs says where each rule applies. What is already in the code is counted per file in
// eslint-suppressions.json, so only a new case fails. After removing old cases run `npm run lint:prune`.
// A real exception stays on its own line: // eslint-disable-next-line salapi/<rule> -- why
// scripts/lint-rules.test.mts runs every rule on the old code it is about.

const problem = (messages, create) => ({ meta: { type: "problem", schema: [], messages }, create });
const calledSetter = node => node?.type === "CallExpression" && node.callee.type === "Identifier" && /^set[A-Z]/.test(node.callee.name);
const keyName = node => node.key.type === "Identifier" ? node.key.name : node.key.value;

/** The balance pill on Home kept its own currency, so Settings, Send and Donate did not follow it. */
const settingOwner = problem({
  own: "A setting has one owner in lib/, and every screen reads it there. Currency and language: useT() (components/I18nProvider). Look: lib/ui/theme-store.ts. Hidden balance: lib/ui/hide-balance.ts. Saved causes: lib/ui/useSavedCauses.ts. A new setting gets its own module in lib/ui, not a key inside a screen.",
}, context => ({
  Identifier(node) {
    if (node.name !== "localStorage") return;
    // `window.localStorage.getItem()` and `localStorage.getItem()` are one use each; a type or an object key is none.
    const parent = node.parent;
    if (parent.type === "Property" && parent.key === node && !parent.shorthand) return;
    context.report({ node, messageId: "own" });
  },
}));

/** Text of a caught error, straight into an answer or a screen: "HostError: Error(Contract, #6)", "fetch failed". */
const rawErrorText = problem({
  raw: "This shows the error's own text, which can be English from a library or the chain. Answer with a sentence for people: stellarFailure() (lib/spend-check.ts) for a transaction, disasterError() (lib/disaster.ts) for the Vault, else a fixed sentence that is in lib/i18n. noteActionFailure() keeps the real cause for the team.",
}, context => {
  const reachesPeople = node => {
    const parent = node.parent;
    if (parent.type === "LogicalExpression" || parent.type === "ConditionalExpression" && parent.test !== node) return reachesPeople(parent);
    return calledSetter(parent) && parent.arguments[0] === node
      || parent.type === "Property" && parent.value === node && ["error", "text"].includes(keyName(parent));
  };
  return {
    // error instanceof Error ? error.message : "…"
    "ConditionalExpression[test.type='BinaryExpression'][test.operator='instanceof'][test.right.name='Error']"(node) {
      const { consequent } = node;
      if (consequent.type === "MemberExpression" && consequent.property.name === "message" && reachesPeople(node))
        context.report({ node, messageId: "raw" });
    },
  };
});

const LABELS = new Set(["aria-label", "alt", "title", "placeholder", "label"]);
/** Names that read the same in all four languages. */
const NAMES = /\b(?:Stellar|Testnet|Salapi|USDC|XLM|Disaster Vault|Google)\b/g;
/** Two words in a row: a sentence for people. One word, a name, a symbol or a code stays out. */
const reads = text => /\p{L}{2,}[\s,.'’:]+\p{L}{2,}/u.test(text.replace(NAMES, "·"));

/** The Vault, the cause cards and the D3 archive each stayed English in Tagalog, Indonesian and Vietnamese. */
const untranslatedText = problem({
  text: "This text stays English in Tagalog, Indonesian and Vietnamese. Put it in the screen's table in lib/i18n and draw it with that table's copy function, for example copy(\"…\") or t(\"…\"). A name that is the same in every language can stay: add it to NAMES in eslint-rules.mjs.",
}, context => ({
  JSXText(node) { if (reads(node.value)) context.report({ node, messageId: "text" }); },
  JSXAttribute(node) {
    if (LABELS.has(node.name.name) && node.value?.type === "Literal" && reads(String(node.value.value))) context.report({ node, messageId: "text" });
  },
}));

const DATE_CALLS = new Set(["toLocaleDateString", "toLocaleTimeString"]);
/** The server writes the day in UTC and the phone in its own zone: another date on screen, and React error 418. */
const dateTimeZone = problem({
  zone: "Without a time zone the server and the phone can write different days. Pass timeZone: \"UTC\" for a calendar day, or the viewer's zone for a moment (viewerTimeZone in lib/time-zone.ts, as app/activity/[id]/page.tsx does). A date only ever drawn in the browser says timeZone: undefined.",
}, context => {
  const check = (node, options) => {
    if (options && options.type !== "ObjectExpression") return;
    if (options?.properties.some(item => item.type === "SpreadElement" || keyName(item) === "timeZone")) return;
    context.report({ node, messageId: "zone" });
  };
  return {
    CallExpression(node) {
      if (node.callee.type === "MemberExpression" && DATE_CALLS.has(node.callee.property.name)) check(node, node.arguments[1]);
    },
    "NewExpression[callee.object.name='Intl'][callee.property.name='DateTimeFormat']"(node) { check(node, node.arguments[1]); },
  };
});

const salapi = {
  rules: { "setting-owner": settingOwner, "raw-error-text": rawErrorText, "untranslated-text": untranslatedText, "date-time-zone": dateTimeZone },
};
export default salapi;
