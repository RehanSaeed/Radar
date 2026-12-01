import { afterEach, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import RepositoryPicker from "./components/RepositoryPicker.vue";
import { repositoryOptionSchema } from "./schemas";

enableAutoUnmount(afterEach);
afterEach(() => vi.unstubAllGlobals());
const github = {
  provider: "github",
  name: "example/app",
  url: "https://github.com/example/app",
};
const ado = {
  provider: "ado",
  name: "example/Project/app",
  url: "https://dev.azure.com/example/Project/_git/app",
};

it("shows configured repositories with named provider icons without account calls", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const panel = mount(RepositoryPicker, {
    props: { modelValue: "", repositories: [github.url, ado.url] },
  });
  expect(panel.findAll('input[type="radio"]')).toHaveLength(2);
  expect(panel.find('svg[aria-label="GitHub"]').exists()).toBe(true);
  expect(panel.find('svg[aria-label="Azure DevOps"]').exists()).toBe(true);
  await panel.get('input[type="search"]').setValue("Project");
  expect(panel.findAll('input[type="radio"]')).toHaveLength(1);
  expect(fetcher).not.toHaveBeenCalled();
});

it("searches both providers, appends continuation results and emits the chosen URL", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ repositories: [github], cursor: { page: 2, skip: 0 } }),
    )
    .mockResolvedValueOnce(Response.json({ repositories: [ado], cursor: null }))
    .mockResolvedValueOnce(
      Response.json({
        repositories: [
          github,
          {
            ...github,
            name: "example/other",
            url: "https://github.com/example/other",
          },
        ],
        cursor: null,
      }),
    );
  vi.stubGlobal("fetch", fetcher);
  const panel = mount(RepositoryPicker, {
    props: { modelValue: "", repositories: [] },
  });
  await panel.get('input[type="search"]').setValue("app");
  await panel.get("form").trigger("submit");
  await flushPromises();
  expect(fetcher).toHaveBeenNthCalledWith(
    1,
    "/repositories",
    expect.objectContaining({
      body: JSON.stringify({ provider: "github", query: "app" }),
    }),
  );
  expect(fetcher).toHaveBeenNthCalledWith(
    2,
    "/repositories",
    expect.objectContaining({
      body: JSON.stringify({ provider: "ado", query: "app" }),
    }),
  );
  await panel.get('input[value="https://github.com/example/app"]').setValue();
  expect(panel.emitted("update:modelValue")?.at(-1)).toEqual([github.url]);
  await panel.get(".repository-picker__more").trigger("click");
  await flushPromises();
  expect(fetcher).toHaveBeenNthCalledWith(
    3,
    "/repositories",
    expect.objectContaining({
      body: JSON.stringify({
        provider: "github",
        query: "app",
        cursor: { page: 2, skip: 0 },
      }),
    }),
  );
  expect(panel.findAll('input[type="radio"]')).toHaveLength(2);
});

it("keeps the successful provider visible when the other fails, and does not apply stale searches", async () => {
  const pending: ((response: Response) => void)[] = [];
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({ repositories: [github], cursor: null }),
    )
    .mockResolvedValueOnce(
      Response.json({ error: "Sign in required" }, { status: 500 }),
    )
    .mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          pending.push(resolve);
        }),
    );
  vi.stubGlobal("fetch", fetcher);
  const panel = mount(RepositoryPicker, {
    props: { modelValue: "", repositories: [] },
  });
  await panel.get("form").trigger("submit");
  await flushPromises();
  expect(panel.findAll('input[type="radio"]')).toHaveLength(1);
  expect(panel.get('[role="alert"]').text()).toContain(
    "Azure DevOps repository search unavailable: Sign in required",
  );
  await panel.get("form").trigger("submit");
  expect(pending).toHaveLength(2);
  await panel.get('input[type="search"]').setValue("new query");
  pending[0](Response.json({ repositories: [github], cursor: null }));
  pending[1](Response.json({ repositories: [ado], cursor: null }));
  await flushPromises();
  expect(panel.findAll('input[type="radio"]')).toHaveLength(0);
  expect(panel.find('[role="alert"]').exists()).toBe(false);
});

it("rejects unsafe URLs and mismatched provider identities at the response boundary", () => {
  expect(
    repositoryOptionSchema.safeParse({ ...github, url: ado.url }).success,
  ).toBe(false);
  expect(
    repositoryOptionSchema.safeParse({
      ...github,
      url: "https://example.test/app",
    }).success,
  ).toBe(false);
  expect(
    repositoryOptionSchema.safeParse({
      ...ado,
      url: "https://dev.azure.com/example/Project/_git/%ZZ",
    }).success,
  ).toBe(false);
});
