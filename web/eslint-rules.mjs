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
    if (parent.type === "LogicalExpression" || parent.type === "TemplateLiteral" || parent.type === "ConditionalExpression" && parent.test !== node) return reachesPeople(parent);
    return calledSetter(parent) && parent.arguments[0] === node
      || parent.type === "Property" && parent.value === node && ["error", "text"].includes(keyName(parent));
  };
  /** `error` of a catch block, or of promise.catch(error => …); also through `(error as Error)`. */
  const isCaught = node => {
    if (node.type === "TSAsExpression") return isCaught(node.expression);
    if (node.type !== "Identifier") return false;
    let scope = context.sourceCode.getScope(node);
    while (scope && !scope.set.has(node.name)) scope = scope.upper;
    return scope?.set.get(node.name).defs.some(def => def.type === "CatchClause"
      || def.type === "Parameter" && def.node.parent.type === "CallExpression" && def.node.parent.callee.property?.name === "catch") ?? false;
  };
  const asksForError = node => node.type === "ConditionalExpression" && node.test.type === "BinaryExpression"
    && node.test.operator === "instanceof" && node.test.right.name === "Error";
  return {
    // error.message, (error as Error).message, error instanceof Error ? error.message : "…"
    "MemberExpression[property.name='message']"(node) {
      if ((isCaught(node.object) || asksForError(node.parent)) && reachesPeople(node)) context.report({ node, messageId: "raw" });
    },
    "CallExpression[callee.name='String'][arguments.length=1]"(node) {
      if (isCaught(node.arguments[0]) && reachesPeople(node)) context.report({ node, messageId: "raw" });
    },
  };
});

const LABELS = new Set(["aria-label", "alt", "title", "placeholder", "label"]);
/** Names that read the same in all four languages. */
const NAMES = /\b(?:Stellar|Testnet|Salapi|USDC|XLM|Disaster Vault|Google)\b/g;
/** Two words in a row: a sentence for people. One word, a name, a web address, a symbol or a code stays out. */
const reads = text => /\p{L}{2,}[\s,.'’:]+\p{L}{2,}/u.test(text.replace(/https?:\S+/g, "·").replace(NAMES, "·"));

/** The Vault, the cause cards and the D3 archive each stayed English in Tagalog, Indonesian and Vietnamese. */
const untranslatedText = problem({
  text: "This text stays English in Tagalog, Indonesian and Vietnamese. Put it in the screen's table in lib/i18n and draw it with that table's copy function, for example copy(\"…\") or t(\"…\"). A name that is the same in every language can stay: add it to NAMES in eslint-rules.mjs.",
}, context => {
  // {"…"}, {ok ? "…" : "…"} and {ready && "…"} as well as plain text.
  const check = node => {
    if (node?.type === "ConditionalExpression") { check(node.consequent); check(node.alternate); }
    else if (node?.type === "LogicalExpression") { check(node.left); check(node.right); }
    else if (node?.type === "JSXExpressionContainer") check(node.expression);
    else if (node?.type === "Literal" && typeof node.value === "string" && reads(node.value)
      || node?.type === "TemplateLiteral" && node.quasis.some(part => reads(part.value.cooked))) context.report({ node, messageId: "text" });
  };
  return {
    JSXText(node) { if (reads(node.value)) context.report({ node, messageId: "text" }); },
    JSXAttribute(node) { if (LABELS.has(node.name.name)) check(node.value); },
    ":matches(JSXElement, JSXFragment) > JSXExpressionContainer": check,
  };
});

const DATE_CALLS = new Set(["toLocaleDateString", "toLocaleTimeString"]);
/** toLocaleString() writes numbers too: only options that ask for a date make it one. */
const DATE_PARTS = new Set(["year", "month", "day", "weekday", "hour", "minute", "dateStyle", "timeStyle"]);
/** The server writes the day in UTC and the phone in its own zone: another date on screen, and React error 418. */
const dateTimeZone = problem({
  zone: "Without a time zone the server and the phone can write different days. Pass timeZone: \"UTC\" for a calendar day, or the viewer's zone for a moment (viewerTimeZone in lib/time-zone.ts, as app/activity/[id]/page.tsx does). A date only ever drawn in the browser says timeZone: undefined.",
}, context => {
  const check = (node, options) => {
    if (options && options.type !== "ObjectExpression") return;
    if (options?.properties.some(item => item.type === "SpreadElement" || keyName(item) === "timeZone")) return;
    context.report({ node, messageId: "zone" });
  };
  const intl = node => { if (node.parent.property?.name !== "resolvedOptions") check(node, node.arguments[1]); };
  return {
    "CallExpression[callee.type='MemberExpression']"(node) {
      const [, options] = node.arguments;
      const { name } = node.callee.property;
      if (DATE_CALLS.has(name) || name === "toLocaleString" && options?.type === "ObjectExpression"
        && options.properties.some(item => item.type === "Property" && DATE_PARTS.has(keyName(item)))) check(node, options);
    },
    "CallExpression[callee.object.name='Intl'][callee.property.name='DateTimeFormat']": intl,
    "NewExpression[callee.object.name='Intl'][callee.property.name='DateTimeFormat']": intl,
  };
});

const bare = node => node?.type === "TSAsExpression" ? bare(node.expression) : node;
/** [], 0, 0n, "0", new Map() and new Set(): an answer that says there is nothing. */
const saysNothing = node => node?.type === "ArrayExpression" && !node.elements.length
  || node?.type === "Literal" && [0, 0n, "0"].includes(node.value)
  || node?.type === "NewExpression" && ["Map", "Set"].includes(node.callee.name) && !node.arguments.length;
const FUNCTION = /Function/;
/** A read that failed came back as an empty list or a zero, and a screen said "no activity yet" or $0.00 (10 fixes, 23 to 26 Dec 2026). */
const unreadAsEmpty = problem({
  unread: "A read that failed is not an empty one: the screen would say there is nothing, or $0.00. Return null and let the screen say it could not be read, as components/screens/ActivityScreen.tsx does. Where nothing is the true answer (a browser store, one row that is no cause), say why on an eslint-disable-next-line.",
}, context => {
  const check = node => { if (saysNothing(bare(node))) context.report({ node, messageId: "unread" }); };
  const handler = node => node.parent.type === "CallExpression" && node.parent.callee.property?.name === "catch" && node.parent.arguments[0] === node;
  return {
    ArrowFunctionExpression(node) { if (node.body.type !== "BlockStatement" && handler(node)) check(node.body); },
    ReturnStatement(node) {
      let up = node.parent;
      while (up && up.type !== "CatchClause" && !FUNCTION.test(up.type)) up = up.parent;
      if (up && (up.type === "CatchClause" || handler(up))) check(node.argument);
    },
  };
});

/** An action that sends what a review showed is called confirm…, as in Prepare → Confirm → Reconcile. An edit is saved by the
 *  form that shows it, so nothing stood where its button is; confirmOpen and confirmText are what a screen shows. */
const CONFIRMS = /^(?:on)?[cC]onfirm(?:$|[A-Z])|V\dConfirm[A-Z]/;
const SENDS_NOTHING = /Edit(?:$|[A-Z])|(?:Open|Text|Label|Title|Copy|Error)$/;
/** A second tap on Review landed on Confirm, which had just taken its place, and sent money (11 fixes, 23 to 26 Dec 2026). */
const unguardedConfirm = problem({
  tap: "This button sends as soon as it is tapped, and it can appear right under a finger that is still tapping: a double tap would approve what nobody has read. Hold it in <Guarded step={…}>, <WalletSheet> or <CtaBar approves={…}> (components/wallet/WalletKit.tsx).",
  name: "This hands a confirm… action on under a name that does not say so, and then nothing checks the button it ends up on. Call it confirm… here too.",
}, context => {
  const variable = node => {
    for (let scope = context.sourceCode.getScope(node); scope; scope = scope.upper) if (scope.set.has(node.name)) return scope.set.get(node.name);
  };
  const said = node => node?.type === "Identifier" || node?.type === "JSXIdentifier" ? node.name : node?.type === "Literal" ? String(node.value) : "";
  const confirms = name => CONFIRMS.test(name) && !SENDS_NOTHING.test(name);
  /** The variable a function is kept in: function f() {}, const f = () => {}, const f = useCallback(() => {}). */
  const kept = fn => {
    if (fn.id) return context.sourceCode.getDeclaredVariables(fn)[0];
    const holder = fn.parent.type === "CallExpression" && /^use(?:Callback|EffectEvent)$/.test(said(fn.parent.callee)) ? fn.parent.parent : fn.parent;
    return holder.type === "VariableDeclarator" && holder.id.type === "Identifier" ? context.sourceCode.getDeclaredVariables(holder)[0] : undefined;
  };
  const uses = found => found.references.filter(ref => ref.isRead()).map(ref => ref.identifier);
  /** <Guarded>, <WalletSheet>, <CtaBar approves={…}> or an element with {...usePressGuard(…)}. */
  const guards = ({ openingElement: { name, attributes } }) => ["Guarded", "WalletSheet"].includes(said(name))
    || said(name) === "CtaBar" && attributes.some(item => said(item.name) === "approves")
    || attributes.some(item => item.type === "JSXSpreadAttribute" && [item.argument, ...item.argument.type === "Identifier" ? variable(item.argument)?.defs.map(def => def.node.init) ?? [] : []]
      .some(from => said(from?.callee) === "usePressGuard"));
  /** Whether every place this is drawn lies in a guard: also a button kept in a variable, or drawn by a function of this file. */
  const guarded = (node, trail = new Set()) => {
    if (trail.has(node)) return true;
    trail.add(node);
    for (let at = node; at; at = at.parent) {
      if (at.type === "JSXElement" && guards(at)) return true;
      const found = at.type === "VariableDeclarator" && at.id.type === "Identifier" ? context.sourceCode.getDeclaredVariables(at)[0]
        : at.type === "AssignmentExpression" && at.left.type === "Identifier" ? variable(at.left) : FUNCTION.test(at.type) ? kept(at) : undefined;
      if (found) return uses(found).length > 0 && uses(found).every(use => guarded(use, trail));
    }
    return false;
  };
  const followed = new Set(), told = new Set();
  const tell = (node, messageId) => { if (!told.has(node)) { told.add(node); context.report({ node, messageId }); } };
  /** From the action up to the button that runs it, through the functions of this file that call it. */
  const follow = start => {
    for (let at = start; at.parent; at = at.parent) {
      const { parent } = at;
      // Handed on by name: the file that calls it is checked in its turn.
      if (parent.type === "Property" && parent.value === at) { if (!confirms(said(parent.key))) tell(parent, "name"); return; }
      if (parent.type === "JSXAttribute") {
        const name = said(parent.name);
        if (confirms(name)) return;
        if (!/^(?:on[A-Z]|action$|formAction$)/.test(name)) {
          // title={copy.confirm} is a word, not an action.
          if (at.expression !== start || start.type === "Identifier" || /actions?$/i.test(said(start.object))) tell(parent, "name");
          return;
        }
        // A switch shows what it is set to, and one more tap sets it back.
        const isSwitch = parent.parent.attributes.some(item => said(item.name) === "role" && said(item.value) === "switch");
        if (!isSwitch && !guarded(parent.parent.parent)) tell(parent, "tap");
        return;
      }
      // What runs by itself is under no finger.
      if (parent.type === "CallExpression" && /^use(?:Layout)?Effect$/.test(said(parent.callee)) && parent.arguments[0] === at) return;
      const found = FUNCTION.test(parent.type) ? kept(parent) : undefined;
      if (!found) continue;
      if (!followed.has(found)) { followed.add(found); uses(found).forEach(follow); }
      return;
    }
  };
  return {
    // actions.confirmGift
    MemberExpression(node) { if (!node.computed && confirms(said(node.property)) && said(node.object) !== "window") follow(node); },
    // An imported action, one given to this component, or a function of this file: a review drawn from what the screen holds
    // sends with an action that is not called confirm… (components/DisasterPartnersV4.tsx).
    Identifier(node) {
      if (!confirms(node.name) || node.parent.type === "MemberExpression" && node.parent.property === node) return;
      const found = variable(node);
      if (!found?.references.some(ref => ref.identifier === node && !ref.init)) return;
      if (found.defs.some(def => def.type === "ImportBinding" ? /actions?$/.test(def.parent.source.value) : ["Parameter", "FunctionName"].includes(def.type) || FUNCTION.test(def.node.init?.type)
        || said(def.node.init?.callee) === "useCallback" || def.node.id?.type === "ObjectPattern" && /actions?$/i.test(said(def.node.init) || said(def.node.init?.property)))) follow(node);
    },
  };
});

const salapi = {
  rules: { "setting-owner": settingOwner, "raw-error-text": rawErrorText, "untranslated-text": untranslatedText, "date-time-zone": dateTimeZone, "unread-as-empty": unreadAsEmpty,
    "unguarded-confirm": unguardedConfirm },
};
export default salapi;
