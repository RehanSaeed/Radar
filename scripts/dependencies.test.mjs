import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";

const require = createRequire(import.meta.url);
const spawn = require("cross-spawn");
const escape = require("cross-spawn/lib/util/escape");

test("installed cross-spawn rejects shell line breaks and protects batch arguments", () => {
  for (const argument of ["safe\necho injected", "safe\recho injected"]) {
    assert.throws(() => escape.argument(argument), TypeError);
    assert.throws(() => escape.batchArgument(argument), TypeError);
    assert.throws(() => escape.batchCommand(argument), TypeError);
  }
  assert.equal(
    escape.batchArgument('" & echo injected & "'),
    '""" & echo injected & """',
  );
  assert.equal(escape.batchArgument("%PATH%"), '"%%cd:~,%PATH%%cd:~,%"');
  assert.equal(escape.batchArgument('a\\\\"b'), '"a\\\\\\\\""b"');
});

test(
  "installed cross-spawn safely forwards Windows batch arguments outside node_modules",
  { skip: process.platform !== "win32" },
  async () => {
    const root = await mkdtemp(join(tmpdir(), "radar-spawn-"));
    try {
      const command = join(root, "forward.cmd");
      await writeFile(command, `@"${process.execPath}" "%~dp0echo.cjs" %*\r\n`);
      await writeFile(
        join(root, "echo.cjs"),
        "process.stdout.write(JSON.stringify(process.argv.slice(2)));",
      );
      const args = [
        '" & echo injected & "',
        "%PATH%",
        "!PATH!",
        'a\\\\"b',
        "C:\\dir\\",
      ];
      const result = spawn.sync(command, args, { encoding: "utf8" });
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), args);
      assert.throws(
        () => spawn.sync(command, ["safe\necho injected"]),
        TypeError,
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
