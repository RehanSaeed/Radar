const refreshInterval = 6e4;
const workItemRefreshInterval = 6e5;
function prUrl(config, id) {
  if (config.provider === "github")
    return `https://github.com/${encodeURIComponent(config.organization)}/${encodeURIComponent(config.repository)}/pull/${String(id)}`;
  return `https://dev.azure.com/${encodeURIComponent(config.organization)}/${encodeURIComponent(config.project)}/_git/${encodeURIComponent(config.repository)}/pullrequest/${String(id)}`;
}
function refreshSelection(config, previous, manual = false, now = Date.now()) {
  return refreshProjectSelection(
    config.projects || [config],
    previous,
    manual,
    now
  );
}
function refreshProjectSelection(projects, previous, manual = false, now = Date.now()) {
  const urls = [
    ...new Set(
      projects.flatMap(
        (project) => project.prs.map((pr) => prUrl(project, pr.id))
      )
    )
  ];
  const attempts = new Map(
    (previous.rows || []).map((row) => [
      row.url,
      Date.parse(row.lastAttemptedAt || row.observedAt || "") || 0
    ])
  );
  const selected = manual || !previous.rows?.length ? urls : urls.sort(
    (a, b) => (attempts.get(a) || 0) - (attempts.get(b) || 0)
  ).slice(0, 1);
  const workItemsAttempted = Date.parse(
    previous.workItemsAttemptedAt || previous.updatedAt || ""
  );
  return {
    urls: new Set(selected),
    refreshWorkItems: manual || !Number.isFinite(workItemsAttempted) || now - workItemsAttempted >= workItemRefreshInterval
  };
}
function createRequestScheduler(backoff, {
  now = Date.now,
  pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  spacing = 2e3
} = {}) {
  const queues = /* @__PURE__ */ new Map();
  const next = /* @__PURE__ */ new Map();
  function check(key) {
    const remaining = (backoff.get(key) || 0) - now();
    if (remaining > 0)
      throw new Error(
        `Azure DevOps requested a cooldown. Retry after ${String(Math.ceil(remaining / 1e3))} seconds.`
      );
  }
  return {
    async run(organization, invoke) {
      const key = organization?.toLowerCase() || "azure-devops";
      const dispatch = async () => {
        check(key);
        const wait = (next.get(key) || 0) - now();
        if (wait > 0) await pause(wait);
        check(key);
        next.set(key, now() + spacing);
        return invoke();
      };
      const job = (queues.get(key) || Promise.resolve()).then(
        dispatch,
        dispatch
      );
      queues.set(key, job);
      try {
        return await job;
      } finally {
        if (queues.get(key) === job) queues.delete(key);
      }
    },
    observe(organization, result) {
      const headers = result.headers || result._meta?.headers || {};
      const retryHeader = headers["retry-after"] || headers["Retry-After"];
      const text = (result.content || []).filter(
        (item) => item.type === "text" && (result.isError || !result.structuredContent && !/^\s*[[{]/.test(item.text || ""))
      ).map((item) => item.text).join("\n");
      const match = /(?:retry[- ]after|try again in)(?:\s*[:=]\s*|\s+)(?:about\s+)?(\d+(?:\.\d+)?)\s*(?:seconds?|s\b)/i.exec(
        text
      );
      const seconds = retryHeader !== void 0 ? Number.isFinite(Number(retryHeader)) ? Number(retryHeader) : (Date.parse(retryHeader) - now()) / 1e3 : match ? Number(match[1]) : null;
      const rateLimited = /\b429\b|TF400733|throttl|rate.limit/i.test(
        text
      );
      const delay = seconds !== null && Number.isFinite(seconds) && seconds > 0 ? (retryHeader !== void 0 ? seconds : Math.max(300, seconds)) * 1e3 : rateLimited ? 3e5 : 0;
      if (delay > 0) {
        const key = organization?.toLowerCase() || "azure-devops";
        backoff.set(
          key,
          Math.max(backoff.get(key) || 0, now() + delay)
        );
      }
    }
  };
}
export {
  createRequestScheduler,
  prUrl,
  refreshInterval,
  refreshProjectSelection,
  refreshSelection,
  workItemRefreshInterval
};
