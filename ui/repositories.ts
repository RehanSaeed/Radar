import { z } from "zod";

export const repositoryDetails = (value: string) => {
  const text = value.trim();
  const parsed = z
    .url()
    .safeParse(
      /^[\w.-]+\/[\w.-]+$/.test(text) ? "https://github.com/" + text : text,
    );
  if (!parsed.success) return undefined;
  const url = new URL(parsed.data);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash
  )
    return undefined;
  let parts: string[];
  try {
    parts = url.pathname
      .replace(/\/$/, "")
      .split("/")
      .slice(1)
      .map(decodeURIComponent);
  } catch {
    return undefined;
  }
  if (
    parts.some(
      (part) =>
        !part || /[/\\?#\p{Cc}]/u.test(part) || part === "." || part === "..",
    )
  )
    return undefined;
  if (
    url.hostname === "github.com" &&
    parts.length === 2 &&
    parts.every((part) => /^[\w.-]+$/.test(part))
  )
    return {
      provider: "github" as const,
      name: parts.join("/"),
      url: url.href.replace(/\/$/, ""),
    };
  if (/^[\w-]+\.visualstudio\.com$/.test(url.hostname)) {
    parts.unshift(url.hostname.split(".")[0] || "");
    url.hostname = "dev.azure.com";
    url.pathname = "/" + parts.map(encodeURIComponent).join("/");
  }
  if (
    url.hostname === "dev.azure.com" &&
    parts.length === 4 &&
    parts[2] === "_git"
  ) {
    return {
      provider: "ado" as const,
      name: [parts[0], parts[1], parts[3]].join("/"),
      url: url.href.replace(/\/$/, ""),
    };
  }
  return undefined;
};
