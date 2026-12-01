import { createServer } from "node:http";
import { once } from "node:events";
import { expect, test } from "vitest";
import { readJsonBody } from "./http.mjs";

test("reads JSON bodies and rejects requests exceeding the byte limit", async () => {
    const server = createServer((request, response) => {
        void readJsonBody(request, 12).then(
            (body) => response.end(JSON.stringify(body)),
            (error: unknown) => {
                response.statusCode = 400;
                response.end(error instanceof Error ? error.message : "Error");
            },
        );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
        const address = server.address();
        if (!address || typeof address === "string")
            throw new Error("Missing test server address.");
        const url = `http://127.0.0.1:${String(address.port)}`;
        const valid = await fetch(url, { method: "POST", body: '{"ok":true}' });
        expect(await valid.json()).toEqual({ ok: true });
        const invalid = await fetch(url, {
            method: "POST",
            body: '{"text":"éé"}',
        });
        expect(invalid.status).toBe(400);
        expect(await invalid.text()).toBe("Request body is too large.");
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) =>
            server.close((error) => {
                if (error) reject(error);
                else resolve();
            }),
        );
    }
});
