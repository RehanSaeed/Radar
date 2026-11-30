import assert from "node:assert/strict";
import { test } from "vitest";
import {
    groupWorkItems,
    remainingWorkTotal,
    workGrid,
    workMosaic,
    retainWorkItems,
    workProgress,
} from "./work.mjs";
import { workItemRecord } from "./work-record.mjs";

test("work progress uses actual completed and remaining work, never missing-as-zero estimates", () => {
    assert.equal(
        workProgress([{ id: 1, remainingWork: 2, completedWork: 6 }]),
        75,
    );
    assert.equal(
        workProgress([{ id: 1, remainingWork: 2, completedWork: null }]),
        null,
    );
    assert.equal(
        workProgress([{ id: 1, remainingWork: null, completedWork: 6 }]),
        null,
    );
    assert.equal(
        workProgress([{ id: 1, remainingWork: 0, completedWork: 6 }]),
        100,
    );
    assert.equal(
        workProgress([{ id: 1, remainingWork: 0, completedWork: 0 }]),
        null,
    );
});

test("failed work-item reads retain last-known icons and estimates with an explicit stale marker", () => {
    const previous = [
        { id: 1, remainingWork: 3, iconUrl: "https://example.test/bug.svg" },
        { id: 2, remainingWork: 8 },
    ];
    const retained = retainWorkItems([], previous, [1], "2026-11-26T14:00:00Z");
    assert.equal(retained.length, 1);
    assert.equal(retained[0].remainingWork, 3);
    assert.equal(retained[0].iconUrl, previous[0].iconUrl);
    assert.equal(retained[0].stale, true);
    assert.equal(retained[0].observedAt, "2026-11-26T14:00:00Z");
    assert.equal(
        retainWorkItems([{ id: 1, remainingWork: 0 }], previous, [1], "")[0]
            .remainingWork,
        0,
    );
    assert.equal(retainWorkItems([], previous, [3], "").length, 0);
});

test("work inventory groups by type then recorded status without losing items", () => {
    const groups = groupWorkItems([
        { id: 1, type: "Task", state: "New" },
        { id: 2, type: "Bug", state: "Active" },
        { id: 3, type: "Task", state: "Active" },
        { id: 4, type: "Task", state: "New" },
    ]);
    assert.deepEqual(
        groups.map((group) => [group.type, group.count]),
        [
            ["Bug", 1],
            ["Task", 3],
        ],
    );
    assert.deepEqual(
        groups[1].states.map((group) => [
            group.state,
            group.items.map((item) => item.id),
        ]),
        [
            ["Active", [3]],
            ["New", [1, 4]],
        ],
    );
});

test("remaining-work totals deduplicate links and distinguish missing estimates from zero", () => {
    const first = {
        id: 1,
        remainingWork: 2.5,
        originalEstimate: 4,
        scope: { organization: "org", project: "project", repository: "repo" },
    };
    assert.deepEqual(
        remainingWorkTotal([
            first,
            first,
            { id: 2, remainingWork: 0, originalEstimate: 2 },
            { id: 3, remainingWork: null },
        ]),
        {
            value: 2.5,
            count: 3,
            estimated: 2,
            unknown: 1,
            originalEstimate: 6,
            originalEstimated: 2,
            originalUnknown: 1,
        },
    );
    assert.deepEqual(remainingWorkTotal([{ id: 1, remainingWork: null }]), {
        value: 0,
        count: 1,
        estimated: 0,
        unknown: 1,
        originalEstimate: 0,
        originalEstimated: 0,
        originalUnknown: 1,
    });
});

test("work grids preserve exact estimated and remaining units including fractions and overrun", () => {
    const sum = (
        grid: ReturnType<typeof workGrid>,
        key: "used" | "remaining" | "overrun",
    ) => grid.cells.reduce((n, cell) => n + cell[key], 0);
    const grid = workGrid({ id: 1, originalEstimate: 8, remainingWork: 2.5 });
    assert.equal(grid.cells.length, 8);
    assert.equal(sum(grid, "used"), 5.5);
    assert.equal(sum(grid, "remaining"), 2.5);
    const overrun = workGrid({
        id: 1,
        originalEstimate: 2,
        remainingWork: 3.5,
    });
    assert.equal(sum(overrun, "remaining"), 2);
    assert.equal(sum(overrun, "overrun"), 1.5);
    assert.equal(
        sum(workGrid({ id: 1, remainingWork: 2.5 }), "remaining"),
        2.5,
    );
    assert.equal(workGrid({ id: 1, originalEstimate: 8 }).cells.length, 0);
    assert.equal(workGrid({ id: 1, remainingWork: 0 }).remaining, 0);
    assert.equal(workGrid({ id: 1, remainingWork: 450 }).omitted, 50);
    assert.equal(
        workItemRecord(
            {
                id: 1,
                fields: { "Microsoft.VSTS.Scheduling.OriginalEstimate": 7 },
            },
            "org",
        ).originalEstimate,
        7,
    );
});

test("one task uses a 2-by-2 mosaic with three of four remaining and a central label", () => {
    const data = workMosaic([{ id: 1, originalEstimate: 4, remainingWork: 3 }]);
    assert.equal(data.columns, 2);
    assert.equal(data.rows, 2);
    assert.equal(data.cells.length, 4);
    assert.equal(
        data.cells.reduce((sum, cell) => sum + cell.remaining, 0),
        3,
    );
    assert.deepEqual(data.groups[0].label, {
        x: 1,
        y: 1,
        width: 2,
        height: 2,
        area: 4,
        centerX: 1,
        centerY: 1,
    });
    assert.equal(data.cells[0].right, false);
    assert.equal(data.cells[0].bottom, false);
});

test("an eight-unit bug badge is vertically centered despite its incomplete final row", () => {
    const data = workMosaic([
        { id: 1, type: "Bug", originalEstimate: 8, remainingWork: 2 },
    ]);
    const label = data.groups[0].label;
    assert.ok(label);
    assert.equal(label.centerY / data.rows, 0.5);
    assert.equal(label.centerX / data.columns, 0.5);
});

test("multiple work items share one mosaic with boundaries and labels inside their own regions", () => {
    const data = workMosaic([
        { id: 1, originalEstimate: 4, remainingWork: 3 },
        { id: 2, originalEstimate: 2, remainingWork: 1.5 },
        { id: 3, remainingWork: null },
    ]);
    assert.equal(data.cells.length, 6);
    assert.equal(data.columns, 3);
    assert.equal(data.rows, 2);
    for (const cell of data.cells) {
        for (const [edge, dx, dy] of [
            ["left", -1, 0],
            ["right", 1, 0],
            ["top", 0, -1],
            ["bottom", 0, 1],
        ] as const) {
            assert.equal(
                cell[edge],
                !data.cells.some(
                    (neighbor) =>
                        neighbor.group === cell.group &&
                        neighbor.x === cell.x + dx &&
                        neighbor.y === cell.y + dy,
                ),
            );
        }
    }
    for (const group of data.groups.filter((group) => group.label)) {
        const label = group.label;
        assert.ok(label);
        const x = Math.floor(label.x),
            y = Math.floor(label.y);
        assert.equal(
            data.cells.find((cell) => cell.x === x && cell.y === y)?.group,
            group.index,
        );
    }
    assert.equal(data.groups[2].label, null);
});

test("each work item's mosaic region stays edge-connected across row breaks", () => {
    for (const estimates of [
        [8, 4, 4, 6],
        [2, 2, 2],
        [1, 7, 3, 5, 2],
    ]) {
        const data = workMosaic(
            estimates.map((estimate, id) => ({
                id,
                originalEstimate: estimate,
                remainingWork: estimate,
            })),
        );
        assert.equal(
            data.cells.length,
            estimates.reduce((sum, value) => sum + value, 0),
        );
        assert.equal(
            new Set(
                data.cells.map((cell) => `${String(cell.x)},${String(cell.y)}`),
            ).size,
            data.cells.length,
        );
        for (const group of data.groups) {
            const cells = data.cells.filter(
                (cell) => cell.group === group.index,
            );
            const remaining = new Set(
                cells.map((cell) => `${String(cell.x)},${String(cell.y)}`),
            );
            const pending: { x: number; y: number }[] = [cells[0]];
            remaining.delete(`${String(cells[0].x)},${String(cells[0].y)}`);
            while (pending.length) {
                const position = pending.pop();
                assert.ok(position);
                const { x, y } = position;
                for (const [dx, dy] of [
                    [-1, 0],
                    [1, 0],
                    [0, -1],
                    [0, 1],
                ]) {
                    if (remaining.delete(`${String(x + dx)},${String(y + dy)}`))
                        pending.push({ x: x + dx, y: y + dy });
                }
            }
            assert.equal(
                remaining.size,
                0,
                `Work item ${String(group.index)} must not split into disconnected shapes`,
            );
            const label = group.label;
            assert.ok(label);
            const { x, y, width, height } = label;
            assert.equal(
                label.centerY,
                (Math.min(...cells.map((cell) => cell.y)) +
                    Math.max(...cells.map((cell) => cell.y)) +
                    1) /
                    2,
            );
            assert.ok(
                cells.some(
                    (cell) =>
                        cell.x === Math.floor(label.centerX) &&
                        cell.y === Math.floor(label.centerY),
                ),
                "Vertically centered labels must stay in their own region",
            );
            assert.equal(
                cells.filter(
                    (cell) =>
                        cell.x >= x - width / 2 &&
                        cell.x < x + width / 2 &&
                        cell.y >= y - height / 2 &&
                        cell.y < y + height / 2,
                ).length,
                width * height,
            );
            const boxWidth =
                Math.max(...cells.map((cell) => cell.x)) -
                Math.min(...cells.map((cell) => cell.x)) +
                1;
            const boxHeight =
                Math.max(...cells.map((cell) => cell.y)) -
                Math.min(...cells.map((cell) => cell.y)) +
                1;
            assert.ok(
                Math.max(boxWidth, boxHeight) / Math.min(boxWidth, boxHeight) <=
                    2,
                "Regions should remain compact blobs, not long strips",
            );
        }
    }
});
