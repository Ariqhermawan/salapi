import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import salapi from "./eslint-rules.mjs";

// Pages for the team or a test, never for people using the app.
const teamOnly = ["app/admin/**", "app/qa-*/**", "app/sprint-2/**"];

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
    rules: { "salapi/raw-error-text": "error", "salapi/date-time-zone": "error" } },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // number-flow's own browser build, copied by scripts/vendor-landing-number-flow.mjs.
    "public/landing/number-flow/**",
  ]),
]);

export default eslintConfig;
