// @vitest-environment node
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
it("working dots finish entering before any leave and only one falls at a time", async () => {
  const css = (
    await readFile(
      join(import.meta.dirname, "components", "ChatActivity.vue"),
      "utf8",
    )
  ).replace(/\s+/g, "");
  const rule = css.match(/animation:chat-working([\d.]+)s[^}]*--i\)\*(\d+)ms/);
  expect(rule).not.toBeNull();
  if (!rule) throw Error("Working animation rule was not found.");
  const duration = Number(rule[1]) * 1000,
    stagger = Number(rule[2]);
  const keyframes = css.match(/@keyframeschat-working\{(.*?)\}\}/);
  if (!keyframes) throw Error("Working animation keyframes were not found.");
  const frames = keyframes[1] + "}";
  const [hidden, landed, departed] = [
    ...frames.matchAll(
      /([\d.]+)%,([\d.]+)%\{opacity:([01]);transform:translateY\((-?\d+)(?:px|rem)?\)/g,
    ),
  ];
  expect([hidden, landed, departed]).toHaveLength(3);
  const fallInStart = (Number(hidden[2]) / 100) * duration;
  const landedAt = (Number(landed[1]) / 100) * duration;
  const fallOutStart = (Number(landed[2]) / 100) * duration;
  const goneAt = (Number(departed[1]) / 100) * duration;
  expect(landedAt - fallInStart).toBeLessThanOrEqual(stagger);
  expect(goneAt - fallOutStart).toBeLessThanOrEqual(stagger);
  expect(landedAt + 7 * stagger).toBeLessThan(fallOutStart);
  expect(goneAt + 7 * stagger).toBeLessThan(duration + fallInStart);
  expect(css).toContain("grid-template-columns:repeat(2,2px)");
  expect(css).toContain("grid-template-rows:repeat(4,2px)");
  for (let index = 0; index < 8; index++)
    expect(css).toContain(
      `.chat-activity__dot--${String(index)}{--i:${String(index)};}`,
    );
});
