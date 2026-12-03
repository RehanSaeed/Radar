import type { Scope, WorkItem } from "../ui/contracts";

type GridCell = { used: number; remaining: number; overrun: number };
type MosaicCell = GridCell & {
    group: number;
    x: number;
    y: number;
    top: boolean;
    bottom: boolean;
    left: boolean;
    right: boolean;
};
type Placement = {
    x: number;
    y: number;
    lengths: number[];
    height: number;
    score: number;
    compactness: number;
};
type Label = {
    x: number;
    y: number;
    width: number;
    height: number;
    area: number;
    centerX: number;
    centerY: number;
};
const amount = (value: number | null | undefined): value is number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0;
const organization = (scope: Partial<Scope> | undefined) =>
    scope?.organization?.toLowerCase();
const uniqueItems = (items: WorkItem[]) => [
    ...new Map(
        items.map((item) => [
            item.url?.toLowerCase() ||
                JSON.stringify([
                    item.scope?.provider || "ado",
                    organization(item.scope),
                    item.scope?.repository.toLowerCase(),
                    item.id,
                ]),
            item,
        ]),
    ).values(),
];

export function storyTaskGroups(items: WorkItem[]) {
    const stories = items.filter((item) => item.type === "User Story");
    const children = new Set<WorkItem>();
    const groups = stories.flatMap((story) => {
        const tasks = items.filter(
            (item) =>
                item.type === "Task" &&
                item.parentId === story.id &&
                organization(item.scope) === organization(story.scope),
        );
        if (!tasks.length) return [];
        for (const task of tasks) children.add(task);
        return [{ story, tasks }];
    });
    const parents = new Set(groups.map((group) => group.story));
    return {
        groups,
        other: items.filter(
            (item) => !parents.has(item) && !children.has(item),
        ),
        estimateItems: items.filter((item) => !parents.has(item)),
    };
}

export function remainingWorkTotal(items: WorkItem[]) {
    const unique = uniqueItems(items);
    let value = 0,
        estimated = 0,
        originalEstimate = 0,
        originalEstimated = 0;
    for (const item of unique) {
        if (amount(item.remainingWork)) {
            value += item.remainingWork;
            estimated++;
        }
        if (amount(item.originalEstimate)) {
            originalEstimate += item.originalEstimate;
            originalEstimated++;
        }
    }
    return {
        value,
        estimated,
        unknown: unique.length - estimated,
        count: unique.length,
        originalEstimate,
        originalEstimated,
        originalUnknown: unique.length - originalEstimated,
    };
}

export function workProgress(items: WorkItem[]) {
    const unique = uniqueItems(items);
    if (!unique.length) return null;
    let completed = 0,
        remaining = 0;
    for (const item of unique) {
        if (!amount(item.remainingWork) || !amount(item.completedWork))
            return null;
        completed += item.completedWork;
        remaining += item.remainingWork;
    }
    return completed + remaining > 0
        ? Math.round((completed / (completed + remaining)) * 100)
        : null;
}

export function retainWorkItems<
    T extends {
        id: number;
        observedAt?: string | null;
        stale?: boolean;
    },
>(
    fresh: T[],
    previous: T[],
    requestedIds: number[],
    previousObservedAt?: string,
) {
    const current = new Map<
        number,
        T & { stale?: boolean; observedAt?: string | null }
    >(fresh.map((item) => [item.id, item]));
    for (const id of requestedIds) {
        if (current.has(id)) continue;
        const old = previous.find((item) => item.id === id);
        if (old)
            current.set(id, {
                ...old,
                stale: true,
                observedAt: old.observedAt || previousObservedAt,
            });
    }
    return [...current.values()];
}

export function workGrid(item: WorkItem) {
    const estimate = amount(item.originalEstimate)
        ? item.originalEstimate
        : null;
    const remaining = amount(item.remainingWork) ? item.remainingWork : null;
    if (remaining === null)
        return { estimate, remaining, cells: [], omitted: 0 };
    const used = estimate === null ? 0 : Math.max(0, estimate - remaining);
    const extent = Math.max(estimate || 0, remaining);
    const overlap = (i: number, start: number, end: number) =>
        Math.max(0, Math.min(i + 1, end) - Math.max(i, start));
    const cells = Array.from(
        { length: Math.min(400, Math.ceil(extent)) },
        (_, i) => ({
            used: overlap(i, 0, used),
            remaining: overlap(
                i,
                used,
                estimate === null ? remaining : Math.max(used, estimate),
            ),
            overrun: estimate === null ? 0 : overlap(i, estimate, remaining),
        }),
    );
    return {
        estimate,
        remaining,
        cells,
        omitted: Math.max(0, extent - cells.length),
    };
}

export function workMosaic(items: WorkItem[]) {
    const groups = items.map((item, index) => ({
        item,
        index,
        ...workGrid(item),
        label: null as Label | null,
    }));
    const total = groups.reduce((sum, group) => sum + group.cells.length, 0),
        root = Math.max(1, Math.ceil(Math.sqrt(total)));
    let best:
        | { cells: MosaicCell[]; columns: number; rows: number; score: number }
        | undefined;
    for (const columns of new Set([
        root,
        Math.ceil(root * 1.2),
        Math.ceil(root * 1.5),
    ])) {
        const cells: MosaicCell[] = [],
            occupied = new Set<string>();
        let rows = 0,
            penalty = 0;
        for (const group of [...groups].sort(
            (a, b) => b.cells.length - a.cells.length || a.index - b.index,
        )) {
            const count = group.cells.length;
            if (!count) continue;
            let placement: Placement | undefined;
            const shapes = new Set<string>();
            for (let width = 1; width <= Math.min(count, columns); width++) {
                const height = Math.ceil(count / width),
                    short = Math.floor(count / height),
                    extra = count % height;
                const lengths = Array.from(
                    { length: height },
                    (_, y) => short + (y < extra ? 1 : 0),
                );
                const actualWidth = lengths[0],
                    shapeKey = lengths.join(",");
                if (shapes.has(shapeKey)) continue;
                shapes.add(shapeKey);
                if (
                    Math.max(actualWidth, height) >
                    2 * Math.min(actualWidth, height)
                )
                    continue;
                const compactness =
                    2 * (actualWidth - height) ** 2 +
                    2 * (actualWidth * height - count);
                search: for (let y = 0; y <= rows; y++) {
                    for (let x = 0; x <= columns - actualWidth; x++) {
                        if (
                            lengths.some((length, dy) =>
                                Array.from(
                                    { length },
                                    (_, dx) =>
                                        `${String(x + dx)},${String(y + dy)}`,
                                ).some((key) => occupied.has(key)),
                            )
                        )
                            continue;
                        const score =
                            Math.max(rows, y + height) * columns + compactness;
                        if (!placement || score < placement.score)
                            placement = {
                                x,
                                y,
                                lengths,
                                height,
                                score,
                                compactness,
                            };
                        break search;
                    }
                }
            }
            if (!placement) throw new Error("Unable to place work mosaic.");
            let index = 0;
            for (const [dy, length] of placement.lengths.entries()) {
                for (let dx = 0; dx < length; dx++) {
                    const x = placement.x + dx,
                        y = placement.y + dy;
                    occupied.add(`${String(x)},${String(y)}`);
                    cells.push({
                        ...group.cells[index++],
                        group: group.index,
                        x,
                        y,
                        top: false,
                        bottom: false,
                        left: false,
                        right: false,
                    });
                }
            }
            rows = Math.max(rows, placement.y + placement.height);
            penalty += placement.compactness;
        }
        const score = columns * rows + penalty;
        if (!best || score < best.score) best = { cells, columns, rows, score };
    }
    if (!best) throw new Error("Unable to build work mosaic.");
    const { cells, columns, rows } = best;
    cells.sort((a, b) => a.y - b.y || a.x - b.x);
    const positions = new Map(
        cells.map((cell) => [`${String(cell.x)},${String(cell.y)}`, cell]),
    );
    for (const cell of cells) {
        const same = (x: number, y: number) =>
            positions.get(`${String(x)},${String(y)}`)?.group === cell.group;
        cell.top = !same(cell.x, cell.y - 1);
        cell.bottom = !same(cell.x, cell.y + 1);
        cell.left = !same(cell.x - 1, cell.y);
        cell.right = !same(cell.x + 1, cell.y);
    }
    for (const group of groups) {
        const runs: { y: number; left: number; right: number }[] = [];
        for (let y = 0; y < rows; y++) {
            const row = cells.filter(
                (cell) => cell.group === group.index && cell.y === y,
            );
            if (row.length)
                runs.push({
                    y,
                    left: row[0].x,
                    right: row[row.length - 1].x + 1,
                });
        }
        let rectangle:
            | {
                  x: number;
                  y: number;
                  width: number;
                  height: number;
                  area: number;
              }
            | undefined;
        for (let start = 0; start < runs.length; start++) {
            let left = runs[start].left,
                right = runs[start].right;
            for (let end = start; end < runs.length; end++) {
                left = Math.max(left, runs[end].left);
                right = Math.min(right, runs[end].right);
                const width = right - left,
                    height = end - start + 1,
                    area = width * height;
                if (width > 0 && (!rectangle || area > rectangle.area))
                    rectangle = {
                        x: left + width / 2,
                        y: runs[start].y + height / 2,
                        width,
                        height,
                        area,
                    };
            }
        }
        if (rectangle) {
            const centerY = (runs[0].y + runs[runs.length - 1].y + 1) / 2;
            const run = runs.find((row) => row.y === Math.floor(centerY));
            if (!run) throw new Error("Unable to position work mosaic label.");
            group.label = {
                ...rectangle,
                centerX: Math.max(
                    run.left + 0.5,
                    Math.min(rectangle.x, run.right - 0.5),
                ),
                centerY,
            };
        }
    }
    return { groups, cells, columns, rows };
}

export function workTypePresentation(type?: string) {
    const defaults: Partial<Record<string, [string, string]>> = {
        Bug: ["icon_insect", "CC293D"],
        Task: ["icon_clipboard", "F2CB1D"],
        "User Story": ["icon_book", "009CCC"],
    };
    const value = type ? defaults[type] : undefined;
    return value
        ? {
              color: "#" + value[1],
              iconUrl: `https://tfsprodwus23.visualstudio.com/_apis/wit/workItemIcons/${value[0]}?color=${value[1]}&v=2`,
          }
        : { color: null, iconUrl: null };
}

export function groupWorkItems(items: WorkItem[]) {
    const types = new Map<string, Map<string, WorkItem[]>>();
    for (const item of items) {
        const type = item.type || "Unknown type",
            state = item.state || "Unknown status";
        let states = types.get(type);
        if (!states) {
            states = new Map();
            types.set(type, states);
        }
        let values = states.get(state);
        if (!values) {
            values = [];
            states.set(state, values);
        }
        values.push(item);
    }
    return [...types]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([type, states]) => ({
            type,
            count: [...states.values()].reduce(
                (sum, values) => sum + values.length,
                0,
            ),
            states: [...states]
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([state, values]) => ({ state, items: values })),
        }));
}
