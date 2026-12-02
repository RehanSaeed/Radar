import { z } from "zod";

export const expansionSchema = z.strictObject({
    chats: z.array(z.string().min(1).max(2048)).max(10000),
    projects: z.array(z.string().min(1).max(2048)).max(10000),
});
