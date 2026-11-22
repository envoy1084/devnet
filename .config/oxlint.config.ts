import { presets } from "@effect/tsgo/oxlint-presets"
import { defineConfig } from "oxlint"

export default defineConfig({
  extends: [
    presets.correctness,
    presets.antipattern,
    presets.effectNative,
    presets.style,
    presets.maintainers
  ],
  plugins: ["typescript", "import", "oxc", "eslint", "unicorn", "node"],
  jsPlugins: [
    { name: "effect", specifier: "@devnet-internal/oxc/oxlint" },
    { name: "landmines-testing", specifier: "@interfere/landmines/testing" },
    { name: "landmines-style", specifier: "@interfere/landmines/style" },
    { name: "landmines-structure", specifier: "@interfere/landmines/structure" },
    { name: "landmines-types", specifier: "@interfere/landmines/types" }
  ],
  categories: {
    correctness: "error",
    suspicious: "error",
    perf: "error"
  },
  ignorePatterns: ["**/dist/**", "**/coverage/**", "**/node_modules/**"],
  rules: {
    "effect/no-bigint-literals": "error",
    "effect/no-import-from-barrel-package": ["error", {
      checkPatterns: ["^effect$", "^effect/(.+/)?[a-z][a-z0-9]*$", "^@effect/[^/]+$"],
      checkRelativeIndexImports: true
    }],
    "effect/no-js-extension-imports": "error",
    "effect/no-opaque-instance-fields": "error",
    "effecttsgo/prefer-barrel-import": "off",
    "effecttsgo/unstable-api-usage": "off",
    "effecttsgo/experimental-api-usage": "off",
    "effecttsgo/prefer-schema-tagged-error": "off",
    "typescript/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
    "typescript/no-import-type-side-effects": "error",
    "typescript/array-type": ["error", { default: "generic", readonly: "generic" }],
    "typescript/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    "typescript/no-unnecessary-type-assertion": "error",
    "typescript/no-unnecessary-type-constraint": "error",
    "typescript/no-useless-empty-export": "error",
    "typescript/no-explicit-any": "off",
    "typescript/no-namespace": "off",
    "typescript/no-empty-object-type": "off",
    "import/no-cycle": "error",
    "import/no-duplicates": "error",
    "import/no-self-import": "error",
    "import/no-empty-named-blocks": "error",
    "eslint/no-console": "error",
    "eslint/no-var": "error",
    "eslint/no-useless-constructor": "error",
    "eslint/no-unneeded-ternary": "error",
    "eslint/no-useless-concat": "error",
    "eslint/no-shadow": "off",
    "typescript/consistent-return": "off",
    "eslint/no-unused-vars": "off",
    "eslint/require-yield": "off",
    "eslint/no-await-in-loop": "off",
    "unicorn/no-abusive-eslint-disable": "error",
    "unicorn/prefer-array-flat-map": "error",
    "unicorn/no-array-sort": "off",
    "unicorn/consistent-function-scoping": "off",
    "no-underscore-dangle": ["error", { allow: ["_tag"] }],
    "landmines-testing/no-fixed-sleep": "error",
    "landmines-testing/no-flake-masking": "error",
    "landmines-testing/no-test-doubles": "error",
    "landmines-testing/no-unsignaled-poll": "error",
    "landmines-style/no-comments": "error",
    "landmines-structure/package-exports": "error",
    "landmines-structure/test-file-names": "error",
    "landmines-types/no-explicit-return-types": "error"
  },
  overrides: [
    {
      files: ["**/src/**"],
      rules: { "landmines-style/no-comments": "off" }
    },
    {
      files: ["**/test/**", "**/typetest/**", "**/scripts/**", "*.config.ts", "vitest.*.ts"],
      rules: {
        "effect/no-bigint-literals": "off",
        "effect/no-import-from-barrel-package": "off"
      }
    },
    {
      files: ["*.config.ts", "vitest.*.ts"],
      rules: { "effecttsgo/node-builtin-import": "off" }
    },
    {
      files: ["**/test/**", "**/typetest/**"],
      rules: {
        "no-restricted-imports": ["error", {
          paths: [{ name: "vitest", message: "Import from @effect/vitest instead." }]
        }]
      }
    },
    {
      files: ["**/src/internal/**", "**/test/**", "**/typetest/**", "**/scripts/**", "*.config.ts", "vitest.*.ts"],
      rules: { "effecttsgo/api-stability-leak": "off" }
    },
    {
      files: ["**/scripts/**", "*.config.ts", "vitest.*.ts"],
      rules: { "effecttsgo/missing-pipeable-signature": "off" }
    }
  ]
})
