export const dependencies = {
    azureDevops: {
        serverName: "azure-devops",
        readTools: ["repo_repository", "repo_pull_request", "repo_pull_request_thread", "pipelines_build", "wit_work_item"],
        optionalWriteTools: ["repo_pull_request_write"],
    },
    github: {
        serverName: "github",
        readTools: ["get_me", "pull_request_read"],
        optionalWriteTools: ["request_copilot_review"],
    },
};
