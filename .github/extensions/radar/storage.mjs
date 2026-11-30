import { access, rename } from "node:fs/promises";
import { join } from "node:path";

export async function migrateDashboardStorage(workspacePath) {
    const legacy = join(workspacePath, "scheduling-dashboards");
    const current = join(workspacePath, "radar-dashboards");
    try { await access(legacy); }
    catch (error) {
        if (error.code === "ENOENT") return;
        throw error;
    }
    try { await access(current); }
    catch (error) {
        if (error.code !== "ENOENT") throw error;
        await rename(legacy, current);
        return;
    }
    throw new Error("Both legacy and Radar dashboard directories exist. Stop the old extension and consolidate the saved dashboards into radar-dashboards before opening Radar; neither directory was changed.");
}
