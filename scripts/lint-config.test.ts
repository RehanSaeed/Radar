import assert from "node:assert/strict";
import { beforeAll, test } from "vitest";
import { ESLint } from "eslint";
const eslint = new ESLint();
const rulesFor = async (text: string) => {
  const [result] = await eslint.lintText(text, {
    filePath: "ui/components/WorkLink.vue",
  });
  assert.ok(result);
  return result.messages.map((message) => message.ruleId);
};
beforeAll(async () => {
  // Initialize the TypeScript project outside individual rule-test budgets.
  await rulesFor(
    '<script setup lang="ts">const value = 1;</script><template><span>{{ value }}</span></template>',
  );
}, 30_000);
test("strict typed lint rejects explicit any", async () => {
  const rules = await rulesFor(
    '<script setup lang="ts">const value: any = 1;</script><template><span>{{ value }}</span></template>',
  );
  assert.ok(rules.includes("@typescript-eslint/no-explicit-any"));
});
test("Vue templates reject branching and both forms of inline styling", async () => {
  const rules = await rulesFor(
    '<script setup lang="ts">const show = true;</script><template><span style="color:red" :style="{color: \'red\'}">{{ show ? "a" : "b" }}</span></template>',
  );
  assert.equal(
    rules.filter((rule) => rule === "vue/no-restricted-syntax").length,
    3,
  );
});
test("public component properties require JSDoc", async () => {
  const rules = await rulesFor(
    '<script setup lang="ts">defineProps<{label:string}>();</script><template><span>{{ label }}</span></template>',
  );
  assert.ok(rules.includes("jsdoc/require-jsdoc"));
});
test("component styles must stay scoped rather than leaking into reused siblings", async () => {
  const source = '<template><span class="sample">Sample</span></template>';
  assert.ok(
    (await rulesFor(source + "<style>.sample{color:red}</style>")).includes(
      "vue/enforce-style-attribute",
    ),
  );
  assert.ok(
    !(
      await rulesFor(source + "<style scoped>.sample{color:red}</style>")
    ).includes("vue/enforce-style-attribute"),
  );
});
