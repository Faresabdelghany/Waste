// One ESLint configuration for the whole workspace. Each package runs
// `eslint .` from its own directory through turbo; patterns below are relative
// to this file, so they still match from inside apps/web or packages/*.
//
// Policy: errors fail CI, warnings do not. Any rule switched off or downgraded
// here says why. Tighten, do not silence.
import { defineConfig, globalIgnores } from "eslint/config"
import nextCoreWebVitals from "eslint-config-next/core-web-vitals"
import nextTypescript from "eslint-config-next/typescript"
import reactHooks from "eslint-plugin-react-hooks"
import tseslint from "typescript-eslint"

export default defineConfig([
  globalIgnores([
    "**/.next/**",
    "**/dist/**",
    "**/.turbo/**",
    "**/playwright-report/**",
    "**/playwright-report-api/**",
    "**/test-results/**",
    "**/test-results-api/**",
    "apps/web/next-env.d.ts",
    "apps/site/next-env.d.ts",
    "apps/site/out/**",
    // MapLibre's tile worker, copied from the package before every build (#788).
    "apps/web/public/maplibre/**",
    // The native Driver App's generated state and the native projects `expo prebuild` writes (ADR-0014).
    "apps/driver/.expo/**",
    "apps/driver/android/**",
    "apps/driver/ios/**",
    "apps/driver/expo-env.d.ts",
  ]),

  // The Next.js app: Next's own core-web-vitals and TypeScript rule sets.
  {
    files: ["apps/web/**/*.{js,jsx,mjs,ts,tsx}"],
    extends: [nextCoreWebVitals, nextTypescript],
    rules: {
      // Measured 2026-09-17 (#47): 38 occurrences across the client-side
      // stores and dialogs. Real smell, but fixing them means reworking how
      // the prototype stores hydrate from localStorage. Warn until then; raise
      // back to "error" when the stores move to the server-backed adapter
      // (build-order step 5).
      "react-hooks/set-state-in-effect": "warn",
      // False positive here: `module` is a domain word (a workspace Module
      // record), not the CommonJS binding this rule protects.
      "@next/next/no-assign-module-variable": "off",
      // The React Compiler is on (apps/web/next.config.mjs, #51), and it skips
      // a component whose manual useMemo it cannot preserve: the component
      // still works, it is only left unoptimised. Measured 2026-12-17: 2
      // occurrences, both in
      // components/settings/organization-access-management.tsx. A warning
      // marks code the compiler skips, as the other react-hooks rules do;
      // raise to "error" once those two are reworked.
      "react-hooks/preserve-manual-memoization": "warn",
    },
  },

  // The marketing site: Next's rule sets with nothing relaxed. It is static
  // pages and a stylesheet, so it carries none of the prototype's stores.
  {
    files: ["apps/site/**/*.{js,jsx,mjs,ts,tsx}"],
    extends: [nextCoreWebVitals, nextTypescript],
  },

  // ADR-0001: the web app never talks to the database. @waste/db and the
  // packages beneath it are server-only; the Hono API is the web's one way in,
  // so a database client or a connection string can never reach the browser
  // bundle by accident.
  {
    files: ["apps/web/**/*.{js,jsx,mjs,ts,tsx}", "apps/site/**/*.{js,jsx,mjs,ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@waste/db", "@waste/db/*", "drizzle-orm", "drizzle-orm/*", "postgres", "postgres/*"],
              message: "The web app never talks to the database (ADR-0001): go through the API in apps/api.",
            },
            {
              // #39/#124: the routing provider's key is server-side only, so the
              // adapter package is the API's and the worker's, never the browser's.
              group: ["@waste/routing", "@waste/routing/*"],
              message: "The routing provider is called server-side only (#39): the web reads Plans through the API in apps/api.",
            },
            {
              // #291 C5: a document is rendered server-side, from the ledger's rows,
              // and pdf-lib would weigh on every page that imported it.
              group: ["@waste/documents", "@waste/documents/*"],
              message: "Documents are rendered server-side (#291 C5): the web downloads a transfer note's file through the API in apps/api.",
            },
            {
              group: ["@waste/process", "@waste/process/*", "@waste/server", "@waste/server/*"],
              message: "The process kit is the API's, the worker's and the Pilot supervisor's: the web binds no port and reads none of their environment.",
            },
          ],
        },
      ],
    },
  },

  // The native Driver App (ADR-0014): the packages' strictness, and React's
  // own rules, since the React Compiler is on there too (app.config.ts) and a
  // `react-hooks/*` finding marks code it would skip. It reaches the data
  // through the driver door alone, as the web does through the API.
  {
    files: ["apps/driver/**/*.{js,mjs,ts,tsx}"],
    extends: [tseslint.configs.recommended, reactHooks.configs.flat.recommended],
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@waste/db", "@waste/db/*", "drizzle-orm", "drizzle-orm/*", "postgres", "postgres/*", "@waste/routing", "@waste/routing/*", "@waste/documents", "@waste/documents/*", "@waste/process", "@waste/process/*", "@waste/server", "@waste/server/*", "@waste/fixtures", "@waste/fixtures/*"],
              message: "The native Driver App reaches Waste through the API's driver door alone (ADR-0004, ADR-0014): no server-only package and no demo data runs on a phone.",
            },
            {
              // The contracts' zod would ride in the app's bundle and run on every launch; the door validates, the app reads types (apps/web does the same).
              group: ["zod", "zod/*"],
              message: "The Driver App imports the contracts as types only: zod runs at the door, not on the phone.",
            },
          ],
        },
      ],
    },
  },
  // Jest's config and the icon script are CommonJS and Node scripts.
  {
    files: ["apps/driver/jest.config.js"],
    languageOptions: { globals: { module: "writable", require: "readonly" } },
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },

  // Playwright suites: `use` is Playwright's fixture function, not React's hook.
  {
    files: ["apps/web/e2e/**/*.ts", "apps/web/playwright.config.ts", "apps/web/e2e-api/**/*.ts", "apps/web/playwright.api.config.ts", "apps/web/playwright.shared.ts"],
    rules: {
      "react-hooks/rules-of-hooks": "off",
    },
  },

  // The demo tenant is development-only: the web shows it and the seed writes
  // it, and the API's and the worker's images install without it (--prod).
  {
    files: ["packages/**/*.ts", "apps/api/**/*.ts", "apps/worker/**/*.ts", "apps/pilot/**/*.ts"],
    ignores: ["packages/fixtures/**", "packages/db/src/seed/**", "packages/db/src/__tests__/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@waste/fixtures", "@waste/fixtures/*"],
              message: "@waste/fixtures is the demo tenant, development-only: the web and packages/db's seed read it, never a runtime module of the API, the worker, the domain or the contracts.",
            },
          ],
        },
      ],
    },
  },

  // Shared packages (domain, contracts, api, worker, pilot, ...): stricter than the app.
  // Package lint scripts should run `eslint . --max-warnings 0`.
  {
    files: ["packages/**/*.ts", "apps/api/**/*.ts", "apps/worker/**/*.ts", "apps/pilot/**/*.ts"],
    extends: [tseslint.configs.recommended],
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
])
