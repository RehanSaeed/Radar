import * as z from "zod/mini";

const requestSchema = z.looseObject({
    chatUrl: z.string(),
    requestId: z.string(),
    expectedPrompt: z.optional(z.string()),
});
type ChatRequest = z.infer<typeof requestSchema>;

export function createChatRequestGuard(
    kind: "estimate" | "fix" | "review" | "summary",
) {
    const attempts = new Set<string>();
    const pending = new Set<string>();
    return async function guard<T>(
        input: unknown,
        send: (request: ChatRequest, markAttempted: () => void) => Promise<T>,
    ): Promise<T> {
        const parsed = z.safeParse(requestSchema, input);
        if (!parsed.success || !/^[0-9a-f-]{36}$/i.test(parsed.data.requestId))
            throw new Error(`Invalid ${kind} request.`);
        const request = parsed.data;
        if (attempts.has(request.requestId))
            throw new Error(
                "This request was already attempted. Check the target chat before sending another request.",
            );
        if (pending.has(request.chatUrl))
            throw new Error(
                `A${kind === "estimate" ? "n estimate" : kind === "review" ? " review" : kind === "fix" ? " fix" : " summary"} request is already being submitted to this chat.`,
            );
        pending.add(request.chatUrl);
        try {
            return await send(request, () => {
                attempts.add(request.requestId);
            });
        } finally {
            pending.delete(request.chatUrl);
        }
    };
}
