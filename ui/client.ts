import { reactive } from "vue";

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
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
      ...(path === "/activity" ? { signal: AbortSignal.timeout(10000) } : {}),
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch (error) {
    if (error instanceof TypeError)
      throw Error(
        "The local dashboard connection is unavailable. Reopen this canvas to reconnect; this does not establish a GitHub or Azure DevOps failure.",
      );
    throw error;
  }
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Request failed");
  return data;
}

export function decodeAvatar(source: string): Promise<string> {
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
  ]).finally(() => clearTimeout(timer));
}

export function createAvatarLoader(read = request, decode = decodeAvatar) {
  const images = new Map<string, Promise<string>>();
  return function avatarImage(source: string): Promise<string> {
    const pending = images.get(source);
    if (pending) return pending;
    const path = "/avatar?url=" + encodeURIComponent(source);
    const job = (async () => {
      const cached = await read<{ image: string | null }>(
        path + "&cacheOnly=true",
      );
      if (cached.image) {
        try {
          return await decode(cached.image);
        } catch {
          await read(path, "DELETE");
        }
      }
      let fetched: { image: string };
      try {
        fetched = await read(path);
      } catch (error) {
        if (
          !/Azure CLI|sign.in|signed.in image connection|credentials/i.test(
            errorMessage(error),
          )
        )
          throw error;
        await read(path + "&browser=true", "POST");
        try {
          return await decode(source);
        } catch (browserError) {
          throw Error(
            errorMessage(error) +
              " Browser photo also unavailable: " +
              errorMessage(browserError),
          );
        }
      }
      try {
        return await decode(fetched.image);
      } catch {
        await read(path, "DELETE");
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
}
export const avatarImage = createAvatarLoader();
export const avatarFailures = reactive(new Map<string, string>());
