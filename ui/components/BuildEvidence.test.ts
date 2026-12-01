import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import BuildEvidence from "./BuildEvidence.vue";
import { row } from "../test/fixtures";
import "../test/component-test-setup";

it("shows recorded pipeline evidence and links only to its source and PR policies", () => {
  const evidence = mount(BuildEvidence, {
    props: {
      row: row({
        evidence: {
          builds: [
            {
              id: 42,
              name: "Synthetic pipeline",
              status: "Failed",
              color: "red",
              url: "https://example.test/build/42",
            },
          ],
        },
      }),
    },
  });
  expect(evidence.get(".build-evidence__link").text()).toContain(
    "Synthetic pipeline · Failed #42",
  );
  expect(evidence.get(".build-evidence__link").attributes("href")).toBe(
    "https://example.test/build/42",
  );
  expect(evidence.get(".build-evidence__policies").attributes("href")).toBe(
    "https://example.test/pr/1?_a=policies",
  );
});
