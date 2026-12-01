import { randomBytes } from "node:crypto";
import { rename, writeFile } from "node:fs/promises";
async function writeJsonAtomically(path, data, indentation) {
  const temporary = path + "." + randomBytes(6).toString("hex") + ".tmp";
  await writeFile(temporary, JSON.stringify(data, null, indentation), "utf8");
  await rename(temporary, path);
}
export {
  writeJsonAtomically
};
