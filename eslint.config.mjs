import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/services/*", "@/services/**", "@/server/services/*", "@/server/services/**", "@/lib/*", "@/lib/**", "@/components/*", "@/components/**"],
              message: "Legacy folders (@/services, @/server/services, @/lib, @/components) are removed. Import from @/modules/*, @/shared/*, or @/infrastructure/*.",
            },
          ],
        },
      ],
    },
  },
  // Architectural Boundary Rules (Modular Monolith)
  {
    files: ["src/shared/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/modules/*", "@/modules/**", "@/infrastructure/*", "@/infrastructure/**", "@/server/*", "@/server/**", "@/services/*", "@/app/*"],
              message: "Shared layer must remain domain- and infrastructure-independent.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/infrastructure/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/modules/*", "@/modules/**", "@/server/*", "@/server/**", "@/services/*", "@/app/*"],
              message: "Infrastructure layer must not depend on business modules or app routes.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/modules/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/app/*", "@/app/**"],
              message: "Domain modules must not import Next.js App Router files.",
            },
            {
              group: [
                "@/modules/*/repositories/*",
                "@/modules/*/services/*",
                "@/modules/*/policies/*",
                "@/modules/*/schemas/*",
                "@/modules/*/hooks/*",
                "@/modules/*/components/*",
                "@/modules/*/types/*",
              ],
              message: "Cross-module imports must go through public entry points (@/modules/<domain> or @/modules/<domain>/server).",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/app/**/*.tsx", "src/shared/components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/infrastructure/database/prisma",
                "@/infrastructure/database/server-db",
                "@/infrastructure/storage/*",
                "@/infrastructure/queue/*",
                "@/infrastructure/integrations/*",
                "@/modules/*/server",
                "@/modules/*/repositories/*",
                "@/modules/*/services/*",
                "@/server/*",
                "@/server/**",
              ],
              message: "Client/UI components must not import privileged server modules or repositories.",
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "public/**",
    "supabase/**",
    "tests/**",
    "e2e/**",
    "playwright-report/**",
    "test-results/**",
    "workers/**",
    "ecosystem.config.cjs",
  ]),
]);

export default eslintConfig;
