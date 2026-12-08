import type { IncomingMessage } from "node:http";

export type AzureFetch = (url: string, init?: RequestInit) => Promise<Response>;

export async function readAzureJson(
    fetcher: AzureFetch,
    token: string,
    url: string,
    init: RequestInit = {},
): Promise<unknown> {
    const response = await fetcher(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: {
            authorization: `Bearer ${token}`,
            accept: "application/json",
            ...(init.body ? { "content-type": "application/json" } : {}),
        },
    });
    if (!response.ok)
        throw new Error(
            `Azure DevOps returned HTTP ${String(response.status)}.`,
        );
    return (await response.json()) as unknown;
}

export async function readJsonBody(
    request: IncomingMessage,
    maxBytes: number,
): Promise<unknown> {
    let body = "";
    for await (const chunk of request) {
        body += String(chunk);
        if (Buffer.byteLength(body) > maxBytes)
            throw new Error("Request body is too large.");
    }
    return JSON.parse(body) as unknown;
}
