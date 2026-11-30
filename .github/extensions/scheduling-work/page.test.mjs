import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { prPresentation, readinessArcs } from "./model.mjs";
import { fixAvailable } from "./fixes.mjs";

const page = await readFile(new URL("./page.html", import.meta.url), "utf8");
function renderer(name, context) {
    let start = page.indexOf("function " + name + "(");
    assert.notEqual(start, -1);
    if (page.slice(start - 6, start) === "async ") start -= 6;
    const end = Math.min(...["\nfunction ", "\nasync function ", "\nconst ", "\nlet "].map(marker => page.indexOf(marker, start + 1)).filter(index => index >= 0));
    return runInNewContext("(" + page.slice(start, end) + ")", context);
}
function node(tag, text, className) {
    return {
        tag, text, className, children: [], attributes: {}, dataset: {},
        style: { setProperty(key, value) { this[key] = value; } },
        append(...children) { this.children.push(...children); },
        setAttribute(key, value) { this.attributes[key] = value; },
    };
}

test("readiness rings expose coloured rich tooltip counts on hover and keyboard focus", () => {
    let binding, shown;
    const counts = { green: 5, amber: 1, red: 2, gray: 0 };
    const ring = renderer("ring", {
        document: { createElementNS: (_, tag) => node(tag) },
        crypto: { randomUUID: () => "test-ring" }, readinessArcs,
        bindTooltip(anchor, show) { binding = { anchor, show }; },
        showChartTooltip(...args) { shown = args; },
    })(counts);
    assert.equal(ring.attributes.tabindex, "0");
    assert.ok(!ring.children.some(child => child.tag === "title"));
    binding.show();
    assert.equal(shown[0], ring);
    assert.deepEqual(Array.from(shown[3], field => [field[1], field[2]]), [[5, "green"], [1, "amber"], [2, "red"], [0, "gray"]]);
});
test("tooltip colour indicators retain readable text and hide decorative dots from assistive technology", () => {
    const create = renderer("tooltipChip", { node });
    const chip = create("Approved", "green");
    assert.equal(chip.style["--tooltip-color"], "var(--green)");
    assert.equal(chip.children[0].attributes["aria-hidden"], "true");
    assert.equal(chip.children[1].text, "Approved");
    assert.equal(create("Bug", "#cc1234").style["--tooltip-color"], "#cc1234");
    assert.equal(create("Unknown", "invalid").style["--tooltip-color"], "var(--gray)");
});

test("work type sections retain their collapsed state across refresh renders", () => {
    const collapsedWorkTypes = new Set();
    const create = renderer("workTypeSection", { node, collapsedWorkTypes, workTypePresentation: () => ({}) });
    const group = { type: "Bug", count: 3 }, first = create(group);
    assert.equal(first.tag, "details");
    assert.equal(first.children[0].tag, "summary");
    assert.equal(first.open, true);
    first.isConnected = true;
    first.open = false;
    first.ontoggle();
    assert.equal(create(group).open, false);
    assert.equal(create({ type: "Task", count: 2 }).open, true);
});

test("avatar loading prefers persistent photo bytes and coalesces repeated renders", async () => {
    const requests = [], source = "https://dev.azure.com/example/avatar";
    const load = renderer("avatarImage", {
        avatarImages: new Map(),
        request: async (path, method) => { requests.push({ path, method }); return { image: path.includes("cacheOnly=true") ? null : "data:image/png;base64,test" }; },
        decodeAvatar: async image => image,
    });
    assert.equal(await load(source), "data:image/png;base64,test");
    assert.equal(await load(source), "data:image/png;base64,test");
    assert.equal(requests.length, 2);
    assert.match(requests[0].path, /cacheOnly=true/);
    assert.ok(!requests[1].path.includes("browser=true"));
    assert.equal(requests[1].method, undefined);
});

test("failed browser and server avatar loads are retryable, not negative-cached", async () => {
    const avatarImages = new Map(), source = "https://dev.azure.com/example/avatar";
    let unavailable = true;
    const load = renderer("avatarImage", {
        avatarImages,
        request: async path => {
            if (path.includes("cacheOnly=true")) return { image: null };
            if (path.includes("browser=true")) return { permitted: true };
            if (unavailable) throw Error("Sign-in required");
            return { image: "data:image/png;base64,test" };
        },
        decodeAvatar: async image => { if (image === source) throw Error("Browser image unavailable"); return image; },
    });
    await assert.rejects(load(source), /Sign-in required/);
    assert.equal(avatarImages.size, 0);
    unavailable = false;
    assert.equal(await load(source), "data:image/png;base64,test");
});
test("browser authentication remains an optional fallback, but cannot bypass a server cooldown", async () => {
        const source = "https://dev.azure.com/example/avatar", requests = [];
        let error = "Azure CLI sign-in is unavailable";
        const load = renderer("avatarImage", {
            avatarImages: new Map(),
            request: async (path, method) => {
                requests.push({ path, method });
                if (path.includes("cacheOnly=true")) return { image: null };
                if (path.includes("browser=true")) return { permitted: true };
                throw Error(error);
            },
            decodeAvatar: async image => image,
        });
        assert.equal(await load(source), source);
        assert.equal(requests.at(-1).method, "POST");
        error = "Azure DevOps requested a cooldown. Retry after 300 seconds.";
        const next = source + "?next";
        const before = requests.length;
        await assert.rejects(load(next), /cooldown/);
        assert.equal(requests.length-before, 2);
        assert.ok(!requests.at(-1).path.includes("browser=true"));
    });
test("browser photo loads time out rather than leaving avatar promises pending forever", async () => {
        let fire, cleared = false, image;
        const decode = renderer("decodeAvatar", {
            Image: class { constructor() { image = this; } decode() { return new Promise(() => {}); } },
            setTimeout(callback) { fire = callback; return 1; },
            clearTimeout() { cleared = true; },
        });
        const pending = decode("https://dev.azure.com/example/avatar");
        fire();
        await assert.rejects(pending, /timed out/);
        assert.equal(image.src, "");
        assert.equal(cleared, true);
    });
test("avatar warnings clear after failed sources subsequently load", () => {
    const notice = {}, avatarFailures = new Map([["source", "Temporary image error"]]);
    const update = renderer("updateAvatarNotice", { $: () => notice, avatarFailures });
    update();
    assert.equal(notice.hidden, false);
    assert.match(notice.textContent, /1 avatar unavailable/);
    avatarFailures.clear();
    update();
    assert.equal(notice.hidden, true);
    assert.equal(notice.textContent, "");
});

test("working indicator fills two columns of four dots individually from bottom to top", () => {
    const indicator = renderer("chatIndicator", { node, lastChatActivity: null, updateChatIndicator() {} })({});
    const dots = indicator.children;
    assert.equal(dots.length, 8);
    const xs = new Set(dots.map(dot => dot.style["--x"]));
    const ys = new Set(dots.map(dot => dot.style["--y"]));
    assert.equal(xs.size, 2);
    assert.equal(ys.size, 4);
    assert.deepEqual(dots.map(dot => dot.style["--i"]).sort((a,b) => a-b), [0,1,2,3,4,5,6,7]);
    const ordered = [...dots].sort((a,b) => a.style["--i"]-b.style["--i"]);
    assert.equal(ordered[0].style["--y"], 13);
    assert.equal(ordered[7].style["--y"], 1);
    assert.ok(dots.every(dot => dot.style["--x"] >= 0 && dot.style["--x"] <= 14 && dot.style["--y"] >= 0 && dot.style["--y"] <= 14));
});
test("working dots finish entering before any leave and only one falls at a time", () => {
    const rule = page.match(/\.chat-pulse\.is-working span \{ animation:chat-working ([\d.]+)s[^}]*--i\)\*(\d+)ms/);
    assert.ok(rule);
    const duration = Number(rule[1])*1000, stagger = Number(rule[2]);
    const frames = page.match(/@keyframes chat-working \{([\s\S]*?)\n\}/)[1];
    const [hidden, landed, departed] = [...frames.matchAll(/([\d.]+)%,([\d.]+)% \{ opacity:([01]); transform:translateY\((-?\d+)(?:px)?\)/g)];
    assert.ok(hidden && landed && departed);
    const fallInStart = Number(hidden[2])/100*duration;
    const landedAt = Number(landed[1])/100*duration;
    const fallOutStart = Number(landed[2])/100*duration;
    const goneAt = Number(departed[1])/100*duration;
    assert.ok(landedAt-fallInStart <= stagger);
    assert.ok(goneAt-fallOutStart <= stagger);
    assert.ok(landedAt+7*stagger < fallOutStart, "all eight dots must be visible together");
    assert.ok(goneAt+7*stagger < duration+fallInStart, "the stack empties before the next cycle");
});
test("merge conflict buttons target the active PR's direct owner, not another chat on a shared card", () => {
    const owner = { id: "owner", url: "ghapp://session/owner", name: "Owner" };
    const unrelated = { id: "other", url: "ghapp://session/other", name: "Other" };
    const row = { id: 1, url: "https://example.test/pr/1", status: "Active", mergeStatus: "conflicts", head: "revision", sessions: [owner] };
    let opened;
    const fixButton = renderer("fixButton", {
        node, fixAvailable, signalIcon: () => node("svg"), bindTooltip() {},
        state: { groups: [{ chats: [unrelated, owner] }] }, estimateMessagingAvailable: true, fixBusy: false,
        openFix(...args) { opened = args; },
    });
    const create = renderer("mergeWarning", { node, prPresentation, signalIcon: () => node("svg"), fixButton });
    const warning = create(row, unrelated, "card");
    const button = warning.children.at(-1);
    assert.equal(button.tag, "button");
    assert.equal(button.disabled, false);
    button.onclick();
    assert.equal(opened[0], row);
    assert.equal(opened[1], owner);
    assert.equal(create({ ...row, sessions: [] }, unrelated, "card").children.at(-1).disabled, true);
    assert.equal(create({ ...row, status: "Completed" }, owner, "card").children.length, 2);
    assert.equal(create({ ...row, mergeStatus: "succeeded" }, owner, "card"), null);
});
test("build and conflict fix controls share compact styling and coloured, keyboard-accessible rich tooltips", () => {
    const owner = { id: "owner", url: "ghapp://session/owner", name: "Owner" };
    const row = { id: 1, status: "Active", mergeStatus: "conflicts", head: "revision", sessions: [owner], checks: { build: { color: "red", text: "1 failed" } } };
    let binding, shown;
    const create = renderer("fixButton", {
        node, fixAvailable, signalIcon: () => node("svg"),
        state: { groups: [{ chats: [owner] }] }, estimateMessagingAvailable: true, fixBusy: false,
        bindTooltip(anchor, show) { binding = { anchor, show }; },
        showChartTooltip(...args) { shown = args; },
    });
    for (const kind of ["build", "conflicts"]) {
        const button = create(row, owner, "card", kind);
        assert.equal(button.className, "check-toggle fix-button");
        assert.equal(button.children.length, 1);
        assert.equal(button.children[0].tag, "svg");
        assert.match(button.attributes["aria-label"], /Ask agent to fix/);
        assert.equal(binding.anchor, button);
        binding.show();
        assert.equal(shown[0], button);
        assert.equal(shown[3][0][2], "red");
        assert.equal(shown[3][2][1], "Owner");
        assert.match(shown[5], /does not merge/);
    }
    assert.equal(create({ ...row, checks: { build: { color: "green" } } }, owner, "card", "build"), null);
});

test("estimate controls match compact action styling and explain the confirmed chat and work-item scope", () => {
    const chat = { id: "owner", name: "Owner", url: "ghapp://session/owner" }, items = [{ id: 1 }, { id: 2 }];
    let binding, shown, opened;
    const create = renderer("estimateButton", {
        node, signalIcon: () => node("svg"),
        estimateMessagingAvailable: true, estimateBusy: false, mutationBusy: false,
        bindTooltip(anchor, show) { binding = { anchor, show }; },
        showChartTooltip(...args) { shown = args; },
        openEstimates(...args) { opened = args; },
    });
    const button = create(chat, items, "card");
    assert.equal(button.className, "check-toggle estimate-button");
    assert.equal(button.children.length, 1);
    assert.equal(button.attributes["aria-label"], "Update estimates");
    assert.equal(binding.anchor, button);
    binding.show();
    assert.equal(shown[0], button);
    assert.ok(shown[3].some(field => field[0] === "Associated chat" && field[1] === "Owner"));
    assert.ok(shown[3].some(field => field[0] === "Linked work items" && field[1] === 2));
    assert.ok(shown[3].some(field => field[0] === "Completed work" && field[1] === "Preserved" && field[2] === "green"));
    assert.match(shown[5], /Submission does not mean estimates have been updated/);
    button.onclick();
    assert.equal(opened[0], chat);
    assert.equal(opened[1], items);
    assert.equal(opened[2], button);
});
test("unavailable estimate actions remain disabled and expose their reason in the rich tooltip", () => {
    for (const flags of [
        { estimateMessagingAvailable: false },
        { estimateBusy: true },
        { mutationBusy: true },
    ]) {
        let show, fields;
        const create = renderer("estimateButton", {
            node, signalIcon: () => node("svg"),
            estimateMessagingAvailable: true, estimateBusy: false, mutationBusy: false, ...flags,
            bindTooltip(_, callback) { show = callback; },
            showChartTooltip(_, source, title, values) { fields = values; },
        });
        const button = create({ id: "owner", name: "Owner" }, [{ id: 1 }], "card");
        assert.equal(button.disabled, true);
        show();
        assert.equal(fields[0][2], "amber");
        assert.notEqual(fields[0][1], "Ask agent to review and update");
    }
});

test("GitHub calendar cells expose rich tooltip interaction instead of disabled buttons", () => {
    const bindings = [];
    let shown;
    const frame = renderer("calendarFrame", {
        node, activityDay: null,
        bindTooltip(anchor, show) { bindings.push({ anchor, show }); },
        showCalendarTooltip(...args) { shown = args; },
    })([{ date: "2026-11-26", count: null }], "github", "contributions", undefined, []);
    assert.equal(frame.className, "calendar-frame");
    const { anchor, show } = bindings[0];
    assert.equal(anchor.tag, "button");
    assert.ok(!anchor.disabled);
    assert.match(anchor.attributes["aria-label"], /not returned/);
    show();
    assert.equal(shown[0], anchor);
    assert.equal(shown[1].count, null);
    anchor.onclick();
    assert.equal(shown[0], anchor);
});

test("calendar tooltips preserve missing GitHub counts and break ADO events down by source", () => {
    let shown;
    const show = renderer("showCalendarTooltip", { showChartTooltip(...args) { shown = args; } });
    show({}, { date: "2026-11-26", count: null }, "contributions", [
        { organization: "microsoft", login: "account", url: "https://github.com/microsoft", days: [] },
    ]);
    assert.equal(shown[3][0][1], "Not returned");
    assert.match(shown[4][0].detail, /Not returned/);
    assert.equal(shown[4][0].url, "https://github.com/microsoft");
    show({}, { date: "2026-11-26", count: 2, events: [
        { kind: "Build", source: "https://example.test/build/1" },
        { kind: "Build", source: "https://example.test/build/1" },
    ] }, "events");
    assert.equal(shown[4].length, 1);
    assert.equal(shown[4][0].label, "2 × Build");
});
