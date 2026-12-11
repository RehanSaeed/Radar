import * as z from "zod/mini";
import { parseResult } from "./discovery.mjs";
import { connectionInterrupted, retryInterruptedRead } from "./model.mjs";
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
const toolsSchema = z.looseObject({
    tools: z.array(z.looseObject({ name: z.string() })),
});

// The host connects MCP servers asynchronously, so a dashboard opened at
// startup can observe a configured server before it has connected.
const startupRetryDelays = [1000, 2000, 4000];
export function createConnectorDiagnostics(
    listTools: (serverName: string) => Promise<unknown>,
    dependencies: Partial<
        Record<string, { serverName: string; readTools: string[] }>
    >,
    pause: (milliseconds: number) => Promise<void> = (milliseconds) =>
        new Promise((resolve) => setTimeout(resolve, milliseconds)),
) {
    const discover = async (serverName: string) => {
        for (const delay of startupRetryDelays) {
            try {
                return await listTools(serverName);
            } catch (error) {
                if (!connectionInterrupted(error)) throw error;
                await pause(delay);
            }
        }
        return listTools(serverName);
    };
    return async (providers: string[]) =>
        Promise.all(
            [...new Set(providers)].map(async (provider) => {
                const dependency = dependencies[provider];
                if (!dependency)
                    throw new Error(
                        `Unknown connector dependency: ${provider}`,
                    );
                try {
                    const { tools } = z.parse(
                        toolsSchema,
                        await discover(dependency.serverName),
                    );
                    const names = new Set(tools.map((tool) => tool.name));
                    const missingTools = dependency.readTools.filter(
                        (name) => !names.has(name),
                    );
                    return {
                        provider,
                        available: true,
                        serverName: dependency.serverName,
                        missingTools,
                        authentication: "unverified",
                        errors: missingTools.length
                            ? [
                                  `${dependency.serverName} MCP is missing required read tools: ${missingTools.join(", ")}. Check the server's enabled tools in Copilot settings. Tool availability does not verify account or repository access.`,
                              ]
                            : [],
                    };
                } catch (error) {
                    const reason = errorMessage(error);
                    const guidance =
                        /authentication|sign.in|unauthorized|\b401\b/i.test(
                            reason,
                        )
                            ? "Use this server's Sign in action in Customize > Installed or the project's Repository customizations > MCP servers."
                            : "Check this server in Customize > Installed or the project's Repository customizations > MCP servers.";
                    return {
                        provider,
                        available: false,
                        serverName: dependency.serverName,
                        authentication: "unverified",
                        errors: [
                            `${dependency.serverName} MCP tool discovery failed: ${reason}. ${guidance}`,
                        ],
                    };
                }
            }),
        );
}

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
            (toolName === "repo_repository" && action === "get") ||
            (toolName === "repo_pull_request" &&
                (action === "get" || action === "list")) ||
            (toolName === "repo_pull_request_thread" && action === "list") ||
            (toolName === "pipelines_build" && action === "list") ||
            (toolName === "wit_work_item" &&
                (action === "get_batch" ||
                    action === "get_type" ||
                    action === "list_for_iteration")) ||
            toolName === "core_list_project_teams" ||
            (toolName === "work" &&
                typeof action === "string" &&
                action.startsWith("get_")) ||
            (toolName === "work" && action === "list_team_iterations");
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
