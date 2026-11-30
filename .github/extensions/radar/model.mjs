export const columns = [
    ["build", "Build status"],
    ["autocomplete", "Auto-complete"],
    ["reviewers", "PR reviewers"],
    ["comments", "Active comments"],
    ["presence", "Proof of Presence"],
    ["requested", "Review requested"],
    ["screenshots", "PR screenshots"],
    ["diff", "Screenshot diff"],
];

export function isRemovedWorkItem(item) {
    return typeof item.state === "string" && item.state.trim().toLowerCase() === "removed";
}

export function dashboardGroups(snapshot) {
    let groups = snapshot.groups;
    if (!groups?.length) {
        const chats = [...new Map((snapshot.rows || []).flatMap(row => row.sessions || []).map(chat => [chat.url, chat])).values()];
        groups = chats.length ? [{
            id: "configured", name: snapshot.config?.projectSession?.name || "Configured group",
            url: snapshot.config?.projectSession?.url, kind: "Explicit configuration; native discovery unavailable", chats,
        }] : [];
    }
    return groups.map(group => ({
        ...group,
        chats: group.chats.filter(chat => chat.id !== group.id && (!group.url || chat.url !== group.url)),
    }));
}

export function selectedGroupRows(groups, rows) {
    const urls = new Set(groups.flatMap(group => [group.url, ...group.chats.map(chat => chat.url)]).filter(Boolean));
    const ids = new Set(groups.flatMap(group => [group.id, ...group.chats.map(chat => chat.id)]).filter(Boolean));
    return rows.filter(row => row.sessions?.some(chat => urls.has(chat.url) || chat.id && ids.has(chat.id)));
}

export function groupChatPrs(groups, rows) {
    const indexed = new Map();
    for (const group of groups) for (const chat of group.chats) {
        const key = chat.id || chat.url || chat, previous = indexed.get(key);
        const prs = rows.filter(row => row.sessions?.some(session => chat.url && session.url === chat.url || chat.id && session.id === chat.id));
        if (previous) previous.prs = [...new Map([...previous.prs, ...prs].map(row => [row.url || row, row])).values()];
        else indexed.set(key, { chat, groupId: group.id, prs: [...new Map(prs.map(row => [row.url || row, row])).values()] });
    }
    const entries = [...indexed.values()];
    const cards = [];
    for (const entry of entries) {
        const shared = cards.filter(card => card.prs.some(pr => pr.url && entry.prs.some(row => row.url === pr.url)));
        if (!shared.length) { cards.push({ ...entry, chats: [entry.chat] }); continue; }
        const target = shared[0];
        target.chats = [...new Map([...shared.flatMap(card => card.chats), entry.chat].map(chat => [chat.id || chat.url || chat, chat])).values()];
        target.prs = [...new Map([...shared.flatMap(card => card.prs), ...entry.prs].map(pr => [pr.url || pr, pr])).values()];
        for (const card of shared.slice(1)) cards.splice(cards.indexOf(card), 1);
    }
    return cards;
}

export const refreshInterval = 60000;
export const workItemRefreshInterval = 600000;
export function refreshSelection(config, previous, manual = false, now = Date.now()) {
    const urls = [...new Set((config.projects || [config]).flatMap(project => project.prs.map(pr => prUrl(project, pr.id))))];
    const attempts = new Map((previous.rows || []).map(row => [row.url, Date.parse(row.lastAttemptedAt || row.observedAt) || 0]));
    const selected = manual || !previous.rows?.length ? urls : urls.sort((a, b) => (attempts.get(a) || 0) - (attempts.get(b) || 0)).slice(0, 1);
    const workItemsAttempted = Date.parse(previous.workItemsAttemptedAt || previous.updatedAt);
    return { urls: new Set(selected), refreshWorkItems: manual || !Number.isFinite(workItemsAttempted) || now - workItemsAttempted >= workItemRefreshInterval };
}

export function githubCalendar(activity, dates) {
    if (!activity?.sources?.length) return null;
    const sources = [...new Map(activity.sources.map(source => [source.login.toLowerCase() + "/" + source.organization.toLowerCase(), source])).values()];
    const counts = new Map();
    for (const source of sources) for (const day of source.days) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day.date) || !Number.isInteger(day.count) || day.count < 0) throw new Error("GitHub returned an invalid daily contribution count.");
        counts.set(day.date, (counts.get(day.date) || 0) + day.count);
    }
    return { days: dates.map(day => ({ date: day.date, count: counts.has(day.date) ? counts.get(day.date) : null })), sources, partial: !!activity.stale || !!activity.errors?.length || sources.some(source => source.restricted > 0) };
}

export function readinessArcs(counts) {
    const values = Object.entries(counts).filter(([, count]) => Number.isFinite(count) && count > 0);
    const total = values.reduce((sum, [, count]) => sum + count, 0);
    let offset = -Math.PI / 2;
    const point = (r, angle) => `${36 + r * Math.cos(angle)} ${36 + r * Math.sin(angle)}`;
    return values.map(([color, count]) => {
        const sweep = count / total * Math.PI * 2;
        const start = offset, end = offset + sweep;
        offset += sweep;
        const large = end - start > Math.PI ? 1 : 0;
        const d = values.length === 1
            ? "M36 2a34 34 0 1 1 0 68a34 34 0 1 1 0-68M36 12a24 24 0 1 0 0 48a24 24 0 1 0 0-48"
            : `M${point(34,start)}A34 34 0 ${large} 1 ${point(34,end)}L${point(24,end)}A24 24 0 ${large} 0 ${point(24,start)}Z`;
        return { color, d, fraction: count / total, separator: values.length > 1 ? `M${point(23,start)}L${point(35,start)}` : null };
    });
}

export function connectionInterrupted(error) {
    return /pending response rejected since connection got disposed|connection (?:got |was )?disposed|connection (?:closed|lost)|not connected/i.test(typeof error === "string" ? error : error?.message || "");
}

export async function retryInterruptedRead(read, report, pause = ms => new Promise(resolve => setTimeout(resolve, ms))) {
    try { return await read(); }
    catch (error) {
        if (!connectionInterrupted(error)) throw error;
        await report(error);
        await pause(1000);
        return read();
    }
}

export function light(color, text, detail = text, url) {
    return { color, text, detail, ...(url ? { url } : {}) };
}

export function prUrl(config, id) {
    if (config.provider === "github") return `https://github.com/${encodeURIComponent(config.organization)}/${encodeURIComponent(config.repository)}/pull/${id}`;
    return `https://dev.azure.com/${encodeURIComponent(config.organization)}/${encodeURIComponent(config.project)}/_git/${encodeURIComponent(config.repository)}/pullrequest/${id}`;
}

export function workItemRecord(record, organization) {
    const f = record.fields;
    const assigned = f["System.AssignedTo"];
    const remaining = f["Microsoft.VSTS.Scheduling.RemainingWork"];
    const completed = f["Microsoft.VSTS.Scheduling.CompletedWork"];
    const original = f["Microsoft.VSTS.Scheduling.OriginalEstimate"];
    return {
        id: record.id, title: f["System.Title"], state: f["System.State"], type: f["System.WorkItemType"],
        assignedTo: typeof assigned === "string" ? assigned : assigned?.displayName || "Unassigned",
        assignedAvatar: typeof assigned === "object" ? assigned?.imageUrl || assigned?._links?.avatar?.href || null : null,
        area: f["System.AreaPath"] || null, iteration: f["System.IterationPath"] || null,
        changedAt: f["System.ChangedDate"] || null, priority: f["Microsoft.VSTS.Common.Priority"] ?? null,
        severity: f["Microsoft.VSTS.Common.Severity"] || null,
        remainingWork: Number.isFinite(remaining) && remaining >= 0 ? remaining : null,
        remainingWorkState: remaining == null ? "not estimated" : Number.isFinite(remaining) && remaining >= 0 ? "estimated" : "invalid estimate",
        completedWork: Number.isFinite(completed) && completed >= 0 ? completed : null,
        originalEstimate: Number.isFinite(original) && original >= 0 ? original : null,
        url: `https://dev.azure.com/${encodeURIComponent(organization)}/${encodeURIComponent(f["System.TeamProject"])}/_workitems/edit/${record.id}`,
    };
}

export function remainingWorkTotal(items) {
    const unique = [...new Map(items.map(item => [item.scope?.organization?.toLowerCase() + "/" + item.id, item])).values()];
    const estimated = unique.filter(item => Number.isFinite(item.remainingWork) && item.remainingWork >= 0);
    const original = unique.filter(item => Number.isFinite(item.originalEstimate) && item.originalEstimate >= 0);
    return {
        value: estimated.reduce((sum, item) => sum + item.remainingWork, 0), estimated: estimated.length, unknown: unique.length - estimated.length, count: unique.length,
        originalEstimate: original.reduce((sum, item) => sum + item.originalEstimate, 0), originalEstimated: original.length, originalUnknown: unique.length - original.length,
    };
}

export function workProgress(items) {
    const unique = [...new Map(items.map(item => [item.scope?.organization?.toLowerCase() + "/" + item.id, item])).values()];
    if (!unique.length || unique.some(item => !Number.isFinite(item.remainingWork) || item.remainingWork < 0 || !Number.isFinite(item.completedWork) || item.completedWork < 0)) return null;
    const completed = unique.reduce((sum, item) => sum + item.completedWork, 0);
    const remaining = unique.reduce((sum, item) => sum + item.remainingWork, 0);
    return completed + remaining > 0 ? Math.round(completed / (completed + remaining) * 100) : null;
}

export function workGrid(item) {
    const estimate = Number.isFinite(item.originalEstimate) && item.originalEstimate >= 0 ? item.originalEstimate : null;
    const remaining = Number.isFinite(item.remainingWork) && item.remainingWork >= 0 ? item.remainingWork : null;
    if (remaining === null) return { estimate, remaining, cells: [], omitted: 0 };
    const used = estimate === null ? 0 : Math.max(0, estimate - remaining);
    const extent = Math.max(estimate || 0, remaining);
    const overlap = (i, start, end) => Math.max(0, Math.min(i + 1, end) - Math.max(i, start));
    const cells = Array.from({ length: Math.min(400, Math.ceil(extent)) }, (_, i) => ({
        used: overlap(i, 0, used),
        remaining: overlap(i, used, estimate === null ? remaining : Math.max(used, estimate)),
        overrun: estimate === null ? 0 : overlap(i, estimate, remaining),
    }));
    return { estimate, remaining, cells, omitted: Math.max(0, extent - cells.length) };
}

export function workMosaic(items) {
    const groups = items.map((item, index) => ({ item, index, ...workGrid(item) }));
    const total = groups.reduce((sum, group) => sum + group.cells.length, 0), root = Math.max(1, Math.ceil(Math.sqrt(total)));
    let best;
    for (const columns of new Set([root, Math.ceil(root * 1.2), Math.ceil(root * 1.5)])) {
        const cells = [], occupied = new Set();
        let rows = 0, penalty = 0;
        for (const group of [...groups].sort((a, b) => b.cells.length - a.cells.length || a.index - b.index)) {
            const count = group.cells.length;
            if (!count) continue;
            let placement;
            const shapes = new Set();
            for (let width = 1; width <= Math.min(count, columns); width++) {
                const height = Math.ceil(count / width), short = Math.floor(count / height), extra = count % height;
                const lengths = Array.from({ length: height }, (_, y) => short + (y < extra ? 1 : 0));
                const actualWidth = lengths[0], shapeKey = lengths.join(",");
                if (shapes.has(shapeKey)) continue;
                shapes.add(shapeKey);
                if (Math.max(actualWidth, height) > 2 * Math.min(actualWidth, height)) continue;
                const compactness = 2 * (actualWidth - height) ** 2 + 2 * (actualWidth * height - count);
                search: for (let y = 0; y <= rows; y++) {
                    for (let x = 0; x <= columns - actualWidth; x++) {
                        if (lengths.some((length, dy) => Array.from({ length }, (_, dx) => `${x + dx},${y + dy}`).some(key => occupied.has(key)))) continue;
                        const score = Math.max(rows, y + height) * columns + compactness;
                        if (!placement || score < placement.score) placement = { x, y, lengths, height, score, compactness };
                        break search;
                    }
                }
            }
            let index = 0;
            for (const [dy, length] of placement.lengths.entries()) {
                for (let dx = 0; dx < length; dx++) {
                    const x = placement.x + dx, y = placement.y + dy;
                    occupied.add(`${x},${y}`);
                    cells.push({ ...group.cells[index++], group: group.index, x, y });
                }
            }
            rows = Math.max(rows, placement.y + placement.height);
            penalty += placement.compactness;
        }
        const score = columns * rows + penalty;
        if (!best || score < best.score) best = { cells, columns, rows, score };
    }
    const { cells, columns, rows } = best;
    cells.sort((a, b) => a.y - b.y || a.x - b.x);
    const positions = new Map(cells.map(cell => [`${cell.x},${cell.y}`, cell]));
    for (const cell of cells) {
        const same = (x, y) => positions.get(`${x},${y}`)?.group === cell.group;
        cell.top = !same(cell.x, cell.y - 1);
        cell.bottom = !same(cell.x, cell.y + 1);
        cell.left = !same(cell.x - 1, cell.y);
        cell.right = !same(cell.x + 1, cell.y);
    }
    for (const group of groups) {
        const runs = [];
        for (let y = 0; y < rows; y++) {
            const row = cells.filter(cell => cell.group === group.index && cell.y === y);
            if (row.length) runs.push({ y, left: row[0].x, right: row.at(-1).x + 1 });
        }
        let best;
        for (let start = 0; start < runs.length; start++) {
            let left = runs[start].left, right = runs[start].right;
            for (let end = start; end < runs.length; end++) {
                left = Math.max(left, runs[end].left);
                right = Math.min(right, runs[end].right);
                const width = right - left, height = end - start + 1, area = width * height;
                if (width > 0 && (!best || area > best.area)) best = { x: left + width / 2, y: runs[start].y + height / 2, width, height, area };
            }
        }
        if (best) {
            const centerY = (runs[0].y + runs.at(-1).y + 1) / 2;
            const run = runs.find(row => row.y === Math.floor(centerY));
            group.label = { ...best, centerX: Math.max(run.left + 0.5, Math.min(best.x, run.right - 0.5)), centerY };
        } else group.label = null;
    }
    return { groups, cells, columns, rows };
}

export function retainWorkItems(fresh, previous, requestedIds, previousObservedAt) {
    const current = new Map(fresh.map(item => [item.id, item]));
    for (const id of requestedIds) {
        if (current.has(id)) continue;
        const old = previous.find(item => item.id === id);
        if (old) current.set(id, { ...old, stale: true, observedAt: old.observedAt || previousObservedAt });
    }
    return [...current.values()];
}

export function workTypePresentation(type) {
    const defaults = { Bug: ["icon_insect", "CC293D"], Task: ["icon_clipboard", "F2CB1D"], "User Story": ["icon_book", "009CCC"] };
    const value = defaults[type];
    return value ? { color: "#" + value[1], iconUrl: `https://tfsprodwus23.visualstudio.com/_apis/wit/workItemIcons/${value[0]}?color=${value[1]}&v=2` } : { color: null, iconUrl: null };
}

export function groupWorkItems(items) {
    const types = new Map();
    for (const item of items) {
        const type = item.type || "Unknown type", state = item.state || "Unknown status";
        if (!types.has(type)) types.set(type, new Map());
        const states = types.get(type);
        if (!states.has(state)) states.set(state, []);
        states.get(state).push(item);
    }
    return [...types].sort(([a], [b]) => a.localeCompare(b)).map(([type, states]) => ({
        type,
        count: [...states.values()].reduce((sum, values) => sum + values.length, 0),
        states: [...states].sort(([a], [b]) => a.localeCompare(b)).map(([state, values]) => ({ state, items: values })),
    }));
}

export function chatActivity(entry) {
    return {
        activity: ["busy", "idle"].includes(entry?.activity?.status) ? entry.activity.status : "unknown",
        busySeconds: Number.isFinite(entry?.activity?.busy_for_seconds) && entry.activity.busy_for_seconds >= 0 ? entry.activity.busy_for_seconds : null,
        mode: entry?.mode || null,
        needsInput: !!(entry?.awaiting_user_input || entry?.awaiting_plan_approval),
    };
}

export function parseResult(result) {
    if (!result || result.isError) {
        throw new Error(result?.content?.filter(x => x.type === "text").map(x => x.text).join("\n") || "The connector returned an error.");
    }
    if (result.structuredContent) return result.structuredContent;
    const blocks = result.content?.filter(x => x.type === "text").map(x => x.text.trim()) || [];
    const text = blocks.find(x => x.startsWith("{") || x.startsWith("["));
    if (!text) throw new Error("The connector returned no JSON data.");
    return JSON.parse(text);
}

export function commentAuthors(pr, threads) {
    if (!threads) return null;
    const identities = [...(pr.reviewers || []), pr.createdBy].filter(Boolean);
    const authors = new Map();
    for (const thread of threads) {
        if (thread.isDeleted || thread.status !== "Active") continue;
        for (const comment of thread.comments || []) {
            if (comment.isDeleted || comment.commentType === "System" || !comment.content?.trim()) continue;
            const author = comment.author || {};
            const name = author.displayName || "Unknown author";
            const key = author.id || author.uniqueName?.toLowerCase() || name;
            if (!authors.has(key)) {
                const identity = identities.find(x =>
                    (author.id && x.id === author.id) ||
                    (author.uniqueName && x.uniqueName?.toLowerCase() === author.uniqueName.toLowerCase()) ||
                    x.displayName === name);
                authors.set(key, { name, count: 0, avatarUrl: author.imageUrl || identity?.imageUrl || null });
            }
            authors.get(key).count++;
        }
    }
    return [...authors.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function reviewParticipants(pr) {
    return (pr.reviewers || []).filter(x => x.id !== pr.createdBy?.id && x.vote !== 0 && Number.isFinite(x.vote)).map(x => ({
        name: x.displayName || "Unnamed reviewer",
        avatarUrl: x.imageUrl || null,
        isGroup: !!x.isContainer,
        color: x.vote >= 5 ? "green" : x.vote < 0 ? "red" : "amber",
        verdict: x.vote === 10 ? "Approved" : x.vote === 5 ? "Approved with suggestions" : x.vote === -10 ? "Rejected" : x.vote === -5 ? "Waiting for author" : `Vote ${x.vote}`,
    }));
}

export function reviewApprovalText(reviewers) {
    const required = reviewers.filter(x => x.required === true);
    const remaining = required.filter(x => !(x.vote >= 5)).length;
    const blocking = reviewers.filter(x => x.vote < 0).length;
    const text = required.length
        ? `${remaining} required approval${remaining === 1 ? "" : "s"} remaining`
        : "Required approval count unavailable";
    return text + (blocking ? ` · ${blocking} changes requested` : "");
}

export function reviewApprovalColor(remaining, blocked = false) {
    return blocked ? "red" : remaining === null ? "gray" : remaining === 0 ? "green" : remaining === 1 ? "amber" : "red";
}

export function retainChecks(checks, previous, keys, observedAt, revision) {
    const retained = { ...checks };
    for (const key of keys) {
        if (!previous?.[key]) continue;
        retained[key] = { ...previous[key], stale: true, observedAt: previous[key].observedAt || observedAt, revision: previous[key].revision || revision, refreshError: checks[key]?.detail };
    }
    return retained;
}

export function classify(pr, threads, buildPage, options, url) {
    const unknown = message => light("gray", "Unknown", message, url + "?_a=policies");
    const checks = Object.fromEntries(columns.map(([key]) => [key, unknown("This check has not been read.")]));
    const merge = pr.lastMergeCommit?.commitId;
    if (buildPage) {
        const latest = new Map();
        for (const build of buildPage.items) {
            if (!merge || build.sourceVersion !== merge) continue;
            const key = build.definitionId;
            const previous = latest.get(key);
            if (!previous || new Date(build.queueTime) > new Date(previous.queueTime)) latest.set(key, build);
        }
        const builds = [...latest.values()];
        const failed = builds.filter(x => ["Failed", "PartiallySucceeded"].includes(x.result));
        const stopped = builds.filter(x => x.result === "Canceled");
        const running = builds.filter(x => x.status !== "Completed");
        const detail = builds.map(x => `${x.definitionName}: ${x.result || x.status} (#${x.id})`).join("\n");
        if (failed.length || stopped.length) checks.build = light("red", [failed.length ? `${failed.length} failed` : "", stopped.length ? `${stopped.length} stopped` : ""].filter(Boolean).join(" · "), detail, url + "?_a=policies");
        else if (running.length) checks.build = light("amber", `${running.length} running / queued`, detail, url + "?_a=policies");
        else if (builds.length) checks.build = light(buildPage.continuationToken ? "amber" : "green", `${builds.length} passed${buildPage.continuationToken ? " (partial)" : ""}`, detail + "\nBuild runs only; this is not an all-policies verdict.", url + "?_a=policies");
        else checks.build = light("gray", "No current-merge builds", "No runs matched the PR's current merge SHA. Older passing runs do not establish current-head success.", url + "?_a=policies");
    }
    const reviewers = pr.reviewers?.filter(x => x.id !== pr.createdBy?.id) || [];
    const blocking = reviewers.filter(x => x.vote < 0);
    const approvals = reviewers.filter(x => x.vote >= 5);
    const required = reviewers.filter(x => x.isRequired);
    const remaining = required.length ? required.filter(x => !(x.vote >= 5)).length : null;
    const reviewDetail = `${approvals.length} approved, ${blocking.length} changes requested, ${reviewers.filter(x => x.vote === 0).length} pending. Counts cover explicitly required reviewers; the minimum-approval policy and latest-iteration validity are not exposed.`;
    checks.reviewers = { ...light(reviewApprovalColor(remaining, blocking.length > 0), reviewApprovalText(reviewers.map(x => ({ required: x.isRequired, vote: x.vote }))), reviewDetail, url), requiredRemaining: remaining, blockingCount: blocking.length };
    if (threads) {
        const active = threads.filter(x => !x.isDeleted && x.status === "Active");
        const comments = active.flatMap(x => x.comments || []).filter(x => !x.isDeleted && x.commentType !== "System" && x.content?.trim());
        checks.comments = light(active.length ? "red" : "green", `${comments.length} active comment${comments.length === 1 ? "" : "s"}`, `${active.length} active threads. Non-deleted comments in Active threads, excluding system comments. Replies are included; this is not a count of distinct findings.`, url + "?_a=overview");
    }
    checks.presence = unknown("The repository's Proof of Presence policy is not exposed by the available read connector. No policy verdict has been inferred.");
    checks.diff = options.ui === false
        ? light("gray", "Not applicable", "This workstream is configured as non-UI.")
        : unknown("Screenshot comparison and its approval have not been verified for this PR revision.");
    checks.autocomplete = pr.isDraft ? light("gray", "Not applicable", "Auto-complete is not actionable while this PR is a draft.", url) : light(pr.autoCompleteSetBy ? "green" : "red", pr.autoCompleteSetBy ? "On" : "Off", "Observed autoCompleteSetBy on the PR. Enabling auto-complete permits Azure DevOps to merge when its requirements are met; changing it requires confirmation.", url);
    const screenshots = /!\[[^\]]*\]\([^)]+\)|<img\b[^>]*\bsrc\s*=/i.test(pr.description || "");
    checks.screenshots = options.ui === false
        ? light("gray", "Not applicable", "This workstream is configured as non-UI.")
        : light(screenshots ? "green" : "red", screenshots ? "Present" : "Missing", "Image markup in the PR description. Image content, availability and revision freshness are not verified.", url);
    checks.requested = light(pr.isDraft ? "gray" : reviewers.length ? "green" : "amber", pr.isDraft ? "Draft" : reviewers.length ? "Reviewers assigned" : "Not requested", "Review request means a non-draft PR with assigned reviewers; it does not imply a reviewer has begun work.", url);
    return checks;
}

export function visibleColumns(checks, definitions = columns) {
    return definitions.filter(([key]) => checks[key]?.text !== "Unknown" && checks[key]?.text !== "Required approval count unavailable" && !(["diff", "screenshots", "autocomplete", "requested"].includes(key) && checks[key]?.text === "Not applicable") && !(checks.requested?.text === "Draft" && ["autocomplete", "requested"].includes(key)));
}

export function prPresentation(status, mergeStatus) {
    const normalized = String(status || "").toLowerCase();
    const merge = String(mergeStatus || "").toLowerCase();
    return {
        label: normalized === "active" ? "Active" : normalized === "draft" ? "Draft" : normalized === "completed" ? "Completed" : normalized === "abandoned" ? "Abandoned" : "Unavailable",
        tone: normalized === "active" ? "active" : normalized === "completed" ? "completed" : normalized === "abandoned" ? "abandoned" : "neutral",
        conflict: merge === "conflicts",
        mergeLabel: merge === "conflicts" ? "Merge conflicts" : merge === "succeeded" ? "No merge conflicts" : merge === "queued" ? "Checking merge conflicts" : merge === "failure" ? "Merge check failed" : merge === "rejectedbypolicy" ? "Merge rejected by policy" : "Merge state unavailable",
    };
}

export function evidenceDetails(pr, threads, buildPage, scope, url) {
    const builds = (buildPage?.items || []).filter(x => x.sourceVersion === pr.lastMergeCommit?.commitId && pr.lastMergeCommit?.commitId);
    const latest = new Map();
    for (const build of builds) {
        if (!latest.has(build.definitionId) || new Date(build.queueTime) > new Date(latest.get(build.definitionId).queueTime)) latest.set(build.definitionId, build);
    }
    const events = [];
    const prefix = `${scope.organization.toLowerCase()}/${scope.project.toLowerCase()}/${scope.repository.toLowerCase()}`;
    function event(id, date, kind, source) {
        if (typeof date === "string" && Number.isFinite(Date.parse(date))) events.push({ id: prefix + "/" + id, date: new Date(date).toISOString().slice(0, 10), kind, source });
    }
    event("pr/" + pr.pullRequestId, pr.creationDate, "PR opened", url);
    for (const thread of threads || []) {
        if (thread.isDeleted) continue;
        for (const comment of thread.comments || []) {
            if (comment.isDeleted || comment.commentType === "System" || !comment.content?.trim()) continue;
            event(`pr/${pr.pullRequestId}/thread/${thread.id}/comment/${comment.id}`, comment.publishedDate || comment.firstPublishedDate, "Comment", url);
        }
    }
    for (const build of buildPage?.items || []) event("build/" + build.id, build.queueTime, "Build queued", `https://dev.azure.com/${encodeURIComponent(scope.organization)}/${encodeURIComponent(scope.project)}/_build/results?buildId=${build.id}`);
    return {
        events,
        activityPartial: threads === null || !buildPage || !!buildPage.continuationToken,
        builds: [...latest.values()].map(x => ({
            id: x.id, name: x.definitionName || "Pipeline", status: x.result || x.status,
            color: ["Failed", "Canceled", "PartiallySucceeded"].includes(x.result) ? "red" : x.status !== "Completed" ? "amber" : x.result === "Succeeded" ? "green" : "gray",
            url: `https://dev.azure.com/${encodeURIComponent(scope.organization)}/${encodeURIComponent(scope.project)}/_build/results?buildId=${x.id}`,
        })),
        reviewers: (pr.reviewers || []).filter(x => x.id !== pr.createdBy?.id).map(x => ({
            name: x.displayName || "Unnamed reviewer", avatarUrl: x.imageUrl || null, isGroup: !!x.isContainer,
            required: !!x.isRequired, vote: Number.isFinite(x.vote) ? x.vote : null,
            color: x.vote >= 5 ? "green" : x.vote < 0 ? "red" : Number.isFinite(x.vote) ? "amber" : "gray",
            verdict: x.vote === 10 ? "Approved" : x.vote === 5 ? "Approved with suggestions" : x.vote === -10 ? "Rejected" : x.vote === -5 ? "Waiting for author" : x.vote === 0 ? "Pending" : "Unknown vote",
        })),
        threads: threads === null ? null : {
            active: threads.filter(x => !x.isDeleted && x.status === "Active").length,
            other: threads.filter(x => !x.isDeleted && x.status !== "Active").length,
        },
        screenshotCount: (pr.description || "").match(/!\[[^\]]*\]\([^)]+\)|<img\b[^>]*\bsrc\s*=/gi)?.length || 0,
        mergeRevision: pr.lastMergeCommit?.commitId || null,
        autoCompleteBy: pr.autoCompleteSetBy?.displayName || null,
    };
}

export function activityCalendar(rows, now = new Date()) {
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const start = new Date(today);
    start.setUTCDate(start.getUTCDate() - 364 - start.getUTCDay());
    const unique = new Map();
    for (const row of rows) for (const event of row.evidence?.events || []) {
        if (event.date >= start.toISOString().slice(0, 10) && event.date <= today.toISOString().slice(0, 10)) unique.set(event.id, event);
    }
    const days = [];
    for (let date = new Date(start); date <= today; date.setUTCDate(date.getUTCDate() + 1)) {
        const key = date.toISOString().slice(0, 10);
        const events = [...unique.values()].filter(x => x.date === key);
        days.push({ date: key, count: events.length, events });
    }
    return { days, total: unique.size, partial: rows.some(x => !x.evidence || x.evidence.activityPartial) };
}

export function autocompleteArguments(pr, scope, enabled) {
    if (typeof enabled !== "boolean") throw new Error("Auto-complete must be a boolean.");
    if (String(pr.status).toLowerCase() !== "active" || pr.isDraft) throw new Error("Auto-complete is available only for active, non-draft PRs.");
    const options = pr.completionOptions || {};
    if (options.bypassPolicy || options.autoCompleteIgnoreConfigIds?.length) throw new Error("This PR has policy-bypass settings. Change auto-complete in Azure DevOps instead.");
    const strategies = { nofastforward: "NoFastForward", squash: "Squash", rebase: "Rebase", rebasemerge: "RebaseMerge" };
    const strategy = options.mergeStrategy ? strategies[String(options.mergeStrategy).toLowerCase()] : options.squashMerge ? "Squash" : "NoFastForward";
    if (!strategy) throw new Error("The PR's merge strategy is not supported. Change auto-complete in Azure DevOps instead.");
    return {
        action: "update", orgName: scope.organization, project: scope.project, repositoryId: scope.repository,
        pullRequestId: pr.pullRequestId, autoComplete: enabled,
        mergeStrategy: strategy, deleteSourceBranch: options.deleteSourceBranch ?? false,
        transitionWorkItems: options.transitionWorkItems ?? true,
        ...(options.mergeCommitMessage ? { mergeCommitMessage: options.mergeCommitMessage } : {}),
    };
}

export async function changeAutocomplete(row, input, read, write) {
    const current = await read();
    if (current.pullRequestId !== row.id) throw new Error("Azure DevOps returned an unexpected PR.");
    if (current.lastMergeSourceCommit?.commitId !== input.expectedHead || !!current.autoCompleteSetBy !== input.expectedEnabled) throw new Error("The PR changed since it was displayed. Refresh and review it before trying again.");
    if (input.enabled === input.expectedEnabled) throw new Error("Choose a different auto-complete setting.");
    const args = autocompleteArguments(current, row.scope, input.enabled);
    try { await write(args); }
    catch (error) { throw new Error(`Auto-complete update was not confirmed: ${error.message}. Check Azure DevOps before retrying.`); }
    let verified;
    try { verified = await read(); }
    catch (error) { throw new Error(`Update sent, but verification failed: ${error.message}. Check Azure DevOps before retrying.`); }
    if (verified.pullRequestId !== row.id || !!verified.autoCompleteSetBy !== input.enabled) throw new Error("Azure DevOps did not confirm the requested auto-complete setting. Check the PR before retrying.");
    return verified;
}

export function validateConfig(config) {
    if (!config || typeof config.title !== "string" || !config.title.trim()) throw new Error("A dashboard title is required.");
    if (config.projects) {
        if (!Array.isArray(config.projects) || config.projects.length > 20) throw new Error("Supply up to 20 project data sources.");
        for (const project of config.projects) validateConfig(project);
        const githubRepos = config.projects.filter(project => project.provider === "github").map(project => `${project.organization}/${project.repository}`.toLowerCase());
        if (new Set(githubRepos).size !== githubRepos.length) throw new Error("Select only one GitHub account per repository.");
        return config;
    }
    if (config.provider === "github") {
        if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(config.account || "") ||
            !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(config.organization || "") ||
            !/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/.test(config.repository || "") ||
            !Array.isArray(config.prs) || config.prs.length || !Array.isArray(config.workItemIds) || config.workItemIds.length)
            throw new Error("Select a GitHub account, owner and repository; GitHub PR associations come from Copilot session metadata.");
        return config;
    }
    if (config.provider && config.provider !== "azure-devops") throw new Error("Unsupported PR provider.");
    if ((config.prs?.length || config.workItemIds?.length) && !["organization", "project", "repository"].every(key => typeof config[key] === "string" && config[key].trim())) throw new Error("Organization, project and repository are required for Azure DevOps records.");
    if (!Array.isArray(config.prs) || config.prs.length > 30 || config.prs.some(x => !Number.isSafeInteger(x.id) || x.id <= 0 || (x.ui !== undefined && typeof x.ui !== "boolean"))) throw new Error("Supply up to 30 PRs with positive numeric IDs and an optional ui boolean.");
    if (new Set(config.prs.map(x => x.id)).size !== config.prs.length) throw new Error("PR IDs must be unique.");
    if (!Array.isArray(config.workItemIds) || config.workItemIds.length > 150 || config.workItemIds.some(x => !Number.isSafeInteger(x) || x <= 0)) throw new Error("Supply up to 150 positive work item IDs.");
    return config;
}

export function parseNativeValue(result) {
    if (typeof result !== "string" && result.resultType !== "success") throw new Error(result.error || result.textResultForLlm || "Copilot discovery was denied or failed.");
    const text = typeof result === "string" ? result : result.textResultForLlm;
    const trimmed = text.trim();
    const json = trimmed.startsWith("[") || trimmed.startsWith("{") ? trimmed : trimmed.slice(trimmed.indexOf("\n[") + 1);
    return JSON.parse(json);
}

export function parseNativeResult(result) {
    const data = parseNativeValue(result);
    if (!Array.isArray(data)) throw new Error("Expected Copilot's session list.");
    return data;
}

export function groupSessions(items, excludedId) {
    const entries = items.filter(x => x.id !== excludedId && !x.is_my_copilot);
    const byId = new Map(entries.map(x => [x.id, x]));
    const parent = item => item.coordinating_creator_session_id || item.parent_session_id || item.creator_session_id;
    const rootsWithChildren = new Set(entries.map(parent).filter(Boolean));
    const groups = new Map();
    for (const item of entries) {
        let current = item;
        const seen = new Set([item.id]);
        let rootId = rootsWithChildren.has(item.id) ? item.id : null;
        while (parent(current)) {
            const id = parent(current);
            if (seen.has(id)) { rootId = null; break; }
            seen.add(id);
            rootId = id;
            if (!byId.has(id)) break;
            current = byId.get(id);
        }
        const root = rootId ? byId.get(rootId) : null;
        const groupId = rootId || "ungrouped";
        if (!groups.has(groupId)) groups.set(groupId, {
            id: groupId,
            name: root?.name || root?.title || (rootId ? "Coordinator not listed" : "Ungrouped chats"),
            url: root?.app_url || null,
            kind: rootId ? "Copilot coordination group" : "No exposed project association",
            chats: [],
        });
        if (item.id === rootId) continue;
        groups.get(groupId).chats.push({ id: item.id, name: item.name || item.title || "Untitled chat", url: item.app_url, containerName: item.project_name || null });
    }
    return [...groups.values()].sort((a, b) => a.id === "ungrouped" ? 1 : b.id === "ungrouped" ? -1 : a.name.localeCompare(b.name));
}
