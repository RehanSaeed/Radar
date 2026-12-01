import js from "@eslint/js";
import vue from "eslint-plugin-vue";
import ts from "typescript-eslint";
import globals from "globals";
import prettier from "eslint-config-prettier";
import accessibility from "eslint-plugin-vuejs-accessibility";
import jsdoc from "eslint-plugin-jsdoc";
import playwright from "eslint-plugin-playwright";
import unicorn from "eslint-plugin-unicorn";

export default ts.config(
  js.configs.recommended,
  ...ts.configs.strictTypeChecked.map((config) => ({
    ...config,
    files: [
      "ui/**/*.{ts,vue}",
      "provider/**/*.mts",
      "scripts/**/*.ts",
      "vite.config.ts",
      "vitest.config.ts",
    ],
  })),
  ...vue.configs["flat/recommended"],
  ...accessibility.configs["flat/recommended"],
  {
    files: [
      "ui/**/*.{ts,vue}",
      "provider/**/*.mts",
      "scripts/**/*.ts",
      "vite.config.ts",
      "vitest.config.ts",
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
        extraFileExtensions: [".vue"],
      },
    },
  },
  {
    files: ["**/*.vue"],
    languageOptions: { parserOptions: { parser: ts.parser } },
    rules: {
      "vue/enforce-style-attribute": ["error", { allow: ["scoped"] }],
      "vue/no-restricted-syntax": [
        "error",
        {
          selector: "VExpressionContainer ConditionalExpression",
          message: "Compute branching presentation in the component script.",
        },
        {
          selector: "VAttribute[directive=false][key.name='style']",
          message: "Use component CSS, not inline styles.",
        },
        {
          selector: "VAttribute[directive=true][key.argument.name='style']",
          message:
            "Use component CSS or intrinsic HTML/SVG sizing, not :style.",
        },
      ],
    },
  },
  {
    files: [
      "ui/**/*.vue",
      "ui/contracts.ts",
      "ui/actions.ts",
      "ui/tooltip.ts",
      "ui/env.d.ts",
    ],
    plugins: { jsdoc },
    rules: {
      "jsdoc/require-jsdoc": ["error", { contexts: ["TSPropertySignature"] }],
    },
  },
  {
    files: [
      "ui/**/*.{ts,vue}",
      "provider/**/*.mts",
      "scripts/**/*.{mjs,ts}",
      "*.ts",
      "*.js",
    ],
    plugins: { unicorn },
    rules: {
      "unicorn/prefer-node-protocol": "error",
      "unicorn/prefer-modern-dom-apis": "error",
      "unicorn/no-new-array": "error",
    },
  },
  {
    ...playwright.configs["flat/recommended"],
    files: ["scripts/check-package.ts"],
  },
  { languageOptions: { globals: { ...globals.browser, ...globals.node } } },
  prettier,
);
