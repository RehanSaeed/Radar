import { reactive, ref } from "vue";
import { z } from "zod";
import {
  avatarSchema,
  fetchedAvatarSchema,
  invalidationSchema,
} from "./schemas";
export const errorMessage = (error: unknown): string => {
  return error instanceof Error ? error.message : String(error);
};
export const request = async <T>(
  path: string,
  schema: z.ZodType<T>,
  method = "GET",
  body?: unknown,
): Promise<T> => {
  const token = document.querySelector<HTMLMetaElement>(
    'meta[name="dashboard-token"]',
  )?.content;
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: {
        "X-Dashboard-Token": token || "",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(path === "/activity" ? { signal: AbortSignal.timeout(35000) } : {}),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (error) {
    if (
      path === "/activity" &&
      (error instanceof Error || error instanceof DOMException) &&
      error.name === "TimeoutError"
    )
      throw Error(
        "The local dashboard activity request timed out. Reopen this canvas if retries do not recover; this does not establish a GitHub or Azure DevOps failure.",
      );
    if (error instanceof TypeError)
      throw Error(
        "The local dashboard connection is unavailable. Reopen this canvas to reconnect; this does not establish a GitHub or Azure DevOps failure.",
      );
    throw error;
  }
  const data: unknown = await response.json();
  if (!response.ok) {
    const failure = z.object({ error: z.string() }).safeParse(data);
    throw Error(
      failure.success
        ? failure.data.error
        : "The dashboard returned an invalid error response.",
    );
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success)
    throw Error(
      "The dashboard returned invalid data for " +
        path.split("?")[0] +
        ": " +
        parsed.error.issues
          .map((issue) => issue.path.join(".") + " " + issue.message)
          .join("; "),
    );
  return parsed.data;
};
export const decodeAvatar = (source: string): Promise<string> => {
  const image = new Image();
  image.referrerPolicy = "no-referrer";
  image.src = source;
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    image.decode().then(() => source),
    new Promise<string>((_, reject) => {
      timer = setTimeout(() => {
        image.src = "";
        reject(Error("Avatar image loading timed out."));
      }, 8000);
    }),
  ]).finally(() => {
    clearTimeout(timer);
  });
};
export const createAvatarLoader = (read = request, decode = decodeAvatar) => {
  const images = new Map<string, Promise<string>>();
  const load = (source: string): Promise<string> => {
    const pending = images.get(source);
    if (pending) return pending;
    const path = "/avatar?url=" + encodeURIComponent(source);
    const job = (async () => {
      const cached = await read(path + "&cacheOnly=true", avatarSchema);
      if (cached.image) {
        try {
          return await decode(cached.image);
        } catch {
          await read(path, invalidationSchema, "DELETE");
        }
      }
      const fetched = await read(path, fetchedAvatarSchema);
      try {
        return await decode(fetched.image);
      } catch {
        await read(path, invalidationSchema, "DELETE");
        throw Error(
          "An avatar image could not be decoded and was removed from the cache.",
        );
      }
    })();
    images.set(source, job);
    job.catch(() => {
      if (images.get(source) === job) images.delete(source);
    });
    return job;
  };
  load.invalidate = async (source: string) => {
    images.delete(source);
    await read(
      "/avatar?url=" + encodeURIComponent(source),
      invalidationSchema,
      "DELETE",
    );
  };
  return load;
};
/** Only GitHub portraits are public; Azure DevOps photos require authenticated REST. */
export const loadableAvatar = (source?: string | null): source is string => {
  if (!source) return false;
  try {
    const url = new URL(source);
    return (
      url.protocol === "https:" &&
      url.hostname === "avatars.githubusercontent.com"
    );
  } catch {
    return false;
  }
};
/**
 * Azure DevOps avatar links from MCP payloads and Gravatar hash links are
 * shown directly by the browser as a best effort; Radar never fetches them.
 */
export const directAvatar = (source?: string | null): source is string => {
  if (!source) return false;
  try {
    const url = new URL(source);
    return (
      url.protocol === "https:" &&
      (url.hostname === "dev.azure.com" ||
        url.hostname === "www.gravatar.com" ||
        url.hostname.endsWith(".visualstudio.com"))
    );
  } catch {
    return false;
  }
};
/** Direct avatar links that failed to load fall back to initials until reload. */
export const directAvatarFailures = new Set<string>();
export const avatarImage = createAvatarLoader();
export const avatarFailures = reactive(new Map<string, string>());
export const avatarRetry = ref(0);
export const retryFailedAvatars = () => {
  if (avatarFailures.size) avatarRetry.value++;
};
