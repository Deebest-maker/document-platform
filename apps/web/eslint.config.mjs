import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  { settings: { next: { rootDir: "apps/web/" } } },
  globalIgnores([
    "**/.next/**",
    "**/out/**",
    "**/.wrangler/**",
    "**/next-env.d.ts",
    "**/playwright-report/**",
    "**/test-results/**",
    "apps/web/public/vendor/**",
    "apps/web/tests/page-foundation/public/**",
  ]),
]);
