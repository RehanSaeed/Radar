import type { IncomingMessage } from "node:http";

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
