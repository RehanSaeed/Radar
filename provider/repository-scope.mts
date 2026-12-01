import * as z from "zod/mini";

const guid = z
    .string()
    .check(z.regex(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i));
const repositorySchema = z.looseObject({
    id: guid,
    name: z.string(),
    projectReference: z.looseObject({ id: guid, name: z.string() }),
});
type Call = (tool: string, args: Record<string, unknown>) => Promise<unknown>;

export async function resolveRepositoryScope(
    call: Call,
    config: { organization: string; project: string; repository: string },
) {
    const common = { orgName: config.organization, project: config.project };
    if (
        z.safeParse(guid, config.project).success &&
        z.safeParse(guid, config.repository).success
    )
        return { ...common, repositoryId: config.repository };
    const repository = z.parse(
        repositorySchema,
        await call("repo_repository", {
            ...common,
            action: "get",
            repositoryNameOrId: config.repository,
        }),
    );
    const matches = (selection: string, id: string, name: string) =>
        [id, name].some(
            (value) => value.toLowerCase() === selection.toLowerCase(),
        );
    if (
        !matches(config.repository, repository.id, repository.name) ||
        !matches(
            config.project,
            repository.projectReference.id,
            repository.projectReference.name,
        )
    )
        throw new Error(
            "Azure DevOps repository lookup returned an unexpected scope.",
        );
    return {
        orgName: config.organization,
        project: repository.projectReference.id,
        repositoryId: repository.id,
    };
}
