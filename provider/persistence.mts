import { randomBytes } from "node:crypto";
import { rename, writeFile } from "node:fs/promises";

export async function writeJsonAtomically(
    path: string,
    data: unknown,
    indentation?: number,
): Promise<void> {
    const temporary = path + "." + randomBytes(6).toString("hex") + ".tmp";
    await writeFile(temporary, JSON.stringify(data, null, indentation), "utf8");
    await rename(temporary, path);
}
