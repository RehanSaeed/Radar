import * as z from "zod/mini";
import { parseResult } from "./discovery.mjs";
import { retryInterruptedRead } from "./model.mjs";
import type { createRequestScheduler } from "./requests.mjs";

const headersSchema = z.record(z.string(), z.string());
const responseSchema = z.looseObject({
    headers: z.optional(headersSchema),
    _meta: z.optional(z.looseObject({ headers: z.optional(headersSchema) })),
    isError: z.optional(z.boolean()),
    structuredContent: z.optional(z.unknown()),
    content: z.optional(
        z.array(
            z.looseObject({
                type: z.string(),
                text: z.optional(z.string()),
            }),
        ),
    ),
});
const thrownResponseSchema = z.looseObject({
    headers: z.optional(headersSchema),
    _meta: z.optional(z.looseObject({ headers: z.optional(headersSchema) })),
    response: z.optional(
        z.looseObject({
            headers: z.optional(headersSchema),
        }),
    ),
});
type Scheduler = ReturnType<typeof createRequestScheduler>;
type Invoke = (
    toolName: string,
    args: Record<string, unknown>,
) => Promise<unknown>;
const errorMessage = (error: unknown) =>
    error instanceof Error ? error.message : String(error);
const thrownToolSignal = (error: unknown) => {
    const parsed = z.safeParse(thrownResponseSchema, error);
    const headers = parsed.success
        ? parsed.data.headers ||
          parsed.data._meta?.headers ||
          parsed.data.response?.headers
        : undefined;
    return {
        isError: true,
        ...(headers ? { headers } : {}),
        content: [{ type: "text", text: errorMessage(error) }],
    };
};

export function createConnectorCall(
    invokeTool: Invoke,
    scheduler: Scheduler,
    report: (message: string) => void | Promise<void>,
    pause?: (milliseconds: number) => Promise<void>,
) {
    return async function call(
        toolName: string,
        args: Record<string, unknown>,
    ) {
        const organization =
            typeof args.orgName === "string" ? args.orgName : undefined;
        const invoke = () =>
            scheduler.run(organization, async () => {
                let raw: unknown;
                try {
                    raw = await invokeTool(toolName, args);
                } catch (error) {
                    scheduler.observe(organization, thrownToolSignal(error));
                    throw error;
                }
                const result = z.parse(responseSchema, raw);
                scheduler.observe(organization, result);
                return parseResult(result);
            });
        const action = args.action;
        const readOnly =
            (toolName === "repo_pull_request" && action === "get") ||
            (toolName === "repo_pull_request_thread" && action === "list") ||
            (toolName === "pipelines_build" && action === "list") ||
            (toolName === "wit_work_item" &&
                (action === "get_batch" || action === "get_type"));
        return readOnly
            ? retryInterruptedRead(
                  invoke,
                  (error) =>
                      report(
                          `Retrying interrupted Azure DevOps read ${toolName}: ${error instanceof Error ? error.message : String(error)}`,
                      ),
                  pause,
              )
            : invoke();
    };
}
