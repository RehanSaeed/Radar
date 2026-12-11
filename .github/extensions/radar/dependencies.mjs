export const dependencies = {
    azureDevops: {
        serverName: "azure-devops",
        readTools: ["repo_repository", "repo_pull_request", "repo_pull_request_thread", "pipelines_build", "wit_work_item"],
        // Sprint capacity reads; their absence is reported in the sprint panel.
        optionalReadTools: ["core_list_project_teams", "work"],
        optionalWriteTools: ["repo_pull_request_write"],
    },
    github: {
        serverName: "github",
        readTools: ["get_me", "pull_request_read"],
        // Contribution history reads; their absence is reported in the activity panel.
        optionalReadTools: ["search_pull_requests"],
        optionalWriteTools: ["request_copilot_review"],
    },
};
