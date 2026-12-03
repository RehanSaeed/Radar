import { expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { z } from "zod";
import { chat, other, row, snapshot } from "../ui/test/fixtures";
import { createChatRequestGuard } from "./chat-requests.mjs";
import { deliverChatRequest } from "./estimates.mjs";
import { prepareSummaryRequest, verifySummaryPrompt } from "./summaries.mjs";

test("summary requests use a verified chat and ask for a report without changes", () => {
    const request = prepareSummaryRequest(snapshot(), chat.url);
    expect(request.chat.id).toBe(chat.id);
    expect(request.message).toContain("what remains");
    expect(request.message).toContain("blockers");
    expect(request.message).toContain("report-only");
    expect(request.message).toContain("Do not modify code, files, branches");
    expect(request.message).toContain('"url": "https://example.test/pr/1"');
    expect(() => {
        verifySummaryPrompt(request.message, request.message);
    }).not.toThrow();
    expect(() => {
        verifySummaryPrompt(request.message, "changed prompt");
    }).toThrow(/exact request/);
    expect(() =>
        prepareSummaryRequest(
            snapshot({
                groups: [
                    {
                        id: "project",
                        name: "Synthetic project",
                        kind: "Coordinator",
                        chats: [{ url: chat.url, name: chat.name }],
                    },
                ],
            }),
            chat.url,
        ),
    ).toThrow(/no longer available/);
});

test("summary requests use the addressed chat's own PRs when a PR is shared", () => {
    const data = snapshot({
        rows: [
            row({ sessions: [chat, other] }),
            row({
                id: 2,
                url: "https://example.test/pr/2",
                sessions: [other],
            }),
        ],
    });
    expect(prepareSummaryRequest(data, chat.url).message).not.toContain(
        "https://example.test/pr/2",
    );
    expect(prepareSummaryRequest(data, other.url).message).toContain(
        "https://example.test/pr/2",
    );
});

test("summary delivery checks host capability, exact prompt and duplicate attempts", async () => {
    const provider = await readFile(
        new URL("../.github/extensions/radar/extension.mjs", import.meta.url),
        "utf8",
    );
    const start = provider.indexOf("async function requestSummary(");
    const end = provider.indexOf("\nasync function requestFix(", start);
    let messagingAvailable = false;
    const calls: {
        name: string;
        arguments: {
            session_id: string | undefined;
            message: string;
            delivery_mode: "immediate";
        };
    }[] = [];
    const requestSummary = z
        .custom<
            (
                id: string,
                input: {
                    chatUrl: string;
                    expectedPrompt: string;
                    requestId: string;
                },
            ) => Promise<unknown>
        >((value) => typeof value === "function")
        .parse(
            runInNewContext("(" + provider.slice(start, end).trim() + ")", {
                guardSummaryRequest: createChatRequestGuard("summary"),
                load: () => Promise.resolve(snapshot()),
                discoverProjects: () => Promise.resolve(snapshot().groups),
                prepareSummaryRequest,
                verifySummaryPrompt,
                deliverChatRequest,
                session: {
                    rpc: {
                        tools: {
                            getCurrentMetadata: () =>
                                Promise.resolve({
                                    tools: messagingAvailable
                                        ? [{ name: "send_session_message" }]
                                        : [],
                                }),
                            execute: (args: (typeof calls)[number]) => {
                                calls.push(args);
                                return Promise.resolve({
                                    resultType: "success",
                                    textResultForLlm: '{"status":"accepted"}',
                                });
                            },
                        },
                    },
                },
            }) as unknown,
        );
    const request = prepareSummaryRequest(snapshot(), chat.url);
    const input = {
        chatUrl: chat.url,
        expectedPrompt: request.message,
        requestId: "11111111-1111-1111-1111-111111111111",
    };
    await expect(requestSummary("test", input)).rejects.toThrow(
        /does not expose chat messaging/,
    );
    expect(calls).toHaveLength(0);
    messagingAvailable = true;
    await expect(
        requestSummary("test", { ...input, expectedPrompt: "stale preview" }),
    ).rejects.toThrow(/exact request/);
    const receipt = await requestSummary("test", input);
    expect(receipt).toMatchObject({ status: "submitted", chatUrl: chat.url });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
        name: "send_session_message",
        arguments: {
            session_id: chat.id,
            message: request.message,
            delivery_mode: "immediate",
        },
    });
    await expect(requestSummary("test", input)).rejects.toThrow(
        /already attempted/,
    );
});
