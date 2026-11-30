// @vitest-environment node
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
it("working dots finish entering before any leave and only one falls at a time", async () => {
  const css = (
    await readFile(join(import.meta.dirname, "style.css"), "utf8")
  ).replace(/\s+/g, "");
  const rule = css.match(
    /\.chat-pulse\.is-workingspan\{animation:chat-working([\d.]+)s[^}]*--i\)\*(\d+)ms/,
  )!;
  expect(rule).not.toBeNull();
  const duration = Number(rule[1]) * 1000,
    stagger = Number(rule[2]);
  const frames = css.match(/@keyframeschat-working\{(.*?)\}\}/)![1] + "}";
  const [hidden, landed, departed] = [
    ...frames.matchAll(
      /([\d.]+)%,([\d.]+)%\{opacity:([01]);transform:translateY\((-?\d+)(?:px)?\)/g,
    ),
  ];
  expect(hidden && landed && departed).toBeTruthy();
  const fallInStart = (Number(hidden[2]) / 100) * duration;
  const landedAt = (Number(landed[1]) / 100) * duration;
  const fallOutStart = (Number(landed[2]) / 100) * duration;
  const goneAt = (Number(departed[1]) / 100) * duration;
  expect(landedAt - fallInStart).toBeLessThanOrEqual(stagger);
  expect(goneAt - fallOutStart).toBeLessThanOrEqual(stagger);
  expect(landedAt + 7 * stagger).toBeLessThan(fallOutStart);
  expect(goneAt + 7 * stagger).toBeLessThan(duration + fallInStart);
});
