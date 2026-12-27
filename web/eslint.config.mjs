import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import salapi from "./eslint-rules.mjs";

// Pages for the team or a test, never for people using the app.
const teamOnly = ["app/admin/**", "app/qa-*/**", "app/sprint-2/**"];

// The app scrolls inside its frame, so the window's own scroll never moves and always reads 0. The third time (Learn,
// Terms, then a category on Donate that opened half way down, 25 Dec 2026) this became a rule. The landing (public/)
// does scroll the window and is not covered.
const windowScroll = ["scrollTo", "scrollBy", "scrollY", "pageYOffset"];
const scrollMessage = 'The app scrolls inside .sl-main (main#app-content), not the window: element.closest(".sl-main")?.scrollTo({ … }), or its scrollTop to read (components/web/WebReader.tsx).';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // React-Compiler readiness rules from eslint-plugin-react-hooks v6. They flag
    // patterns that work correctly but are not React-Compiler-optimized: on-mount
    // data loads via useEffect (the app's screen-load pattern), Math.random in a
    // purely cosmetic confetti, and a stateless render-helper component. Downgraded
    // to warn pending a dedicated refactor pass; the React Compiler is not adopted
    // yet, so these are advisory, not correctness gates. rules-of-hooks and
    // exhaustive-deps stay at their stricter defaults.
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/static-components": "warn",
    },
  },
  // Salapi's own rules, for mistakes that came back (eslint-rules.mjs).
  { files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"], ignores: teamOnly, plugins: { salapi },
    rules: { "salapi/untranslated-text": "error" } },
  // I18nProvider is the owner of language and currency.
  { files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"], ignores: [...teamOnly, "components/I18nProvider.tsx"], plugins: { salapi },
    rules: { "salapi/setting-owner": "error" } },
  { files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "lib/**/*.ts"], ignores: teamOnly, plugins: { salapi },
    rules: { "salapi/raw-error-text": "error", "salapi/date-time-zone": "error", "salapi/unread-as-empty": "error" } },
  // Server and money code (actions, routes, lib): a check that was taken out often leaves the name it read behind.
  { files: ["app/**/*.ts", "lib/**/*.ts"], rules: { "@typescript-eslint/no-unused-vars": "error" } },
  // Also on the team's pages: Sprint 2 settlement sends real Testnet USDC.
  { files: ["app/**/*.tsx", "components/**/*.tsx"], plugins: { salapi }, rules: { "salapi/unguarded-confirm": "error" } },
  { files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "hooks/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"], ignores: teamOnly, rules: {
    "no-restricted-globals": ["error", ...windowScroll.map(name => ({ name, message: scrollMessage }))],
    "no-restricted-properties": ["error", ...windowScroll.map(property => ({ object: "window", property, message: scrollMessage }))],
  } },
  // Some screens never reach it: the app leaves the text of a refused answer unread, and Chromium keeps such a request open.
  { files: ["e2e/**/*.ts"], rules: { "no-restricted-syntax": ["error", { selector: 'Literal[value="networkidle"]',
    message: "Wait for what the test needs: an element, awake(locator), or untilSettled(page) for a finished screen (e2e/helpers.ts)." },
  // 27 Dec 2026: such a selector finds nothing on a production build, so the test measured nothing there and passed.
  ...["Literal[value=/class[*$^]?=['\"]?__/]", "TemplateElement[value.raw=/class[*$^]?=['\"]?__/]"].map(selector => ({ selector,
    message: "A production build names it \"hash_name\", with one underscore: use a role, a label or data-testid, or end the class at _name." }))] } },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // number-flow's own browser build, copied by scripts/vendor-landing-number-flow.mjs.
    "public/landing/number-flow/**",
    // Built from scripts/admin-panel/client.ts, which is linted; scripts/admin-kit.test.mts fails when the two differ.
    "public/admin-panel.js",
  ]),
]);

export default eslintConfig;
