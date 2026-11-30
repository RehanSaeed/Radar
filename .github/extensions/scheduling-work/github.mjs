import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);
export const microsoftOrganizations = ["microsoft", "Azure", "dotnet", "aspnet", "OfficeDev", "PowerShell"];
async function graphql(query, env) {
    const { stdout } = await execute("gh", ["api", "graphql", "-f", "query=" + query], { env: { ...env, GH_HOST: "github.com" }, timeout: 45000, maxBuffer: 4194304, windowsHide: true });
    const result = JSON.parse(stdout);
    if (result.errors?.length) throw new Error(result.errors.map(error => error.message).join("; "));
    return result.data;
}

export async function readGithubActivity(env = process.env, query = graphql) {
    const organizations = await query("query{" + microsoftOrganizations.map((name, i) => `org${i}:organization(login:${JSON.stringify(name)}){id login url}`).join(" ") + "}", env);
    const scopes = Object.values(organizations).filter(Boolean);
    if (!scopes.length) throw new Error("Microsoft GitHub organizations could not be resolved.");
    const accounts = [env, ...Object.entries(env).filter(([key, value]) => /^COPILOT_GH_ACCOUNT_github_2E_com_/i.test(key) && value).map(([, token]) => ({ ...env, GH_TOKEN: token }))];
    const sources = [], errors = [], seen = new Set();
    for (const account of accounts) {
        try {
            const fields = scopes.map((org, i) => `org${i}:contributionsCollection(organizationID:${JSON.stringify(org.id)}){restrictedContributionsCount contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}`).join(" ");
            const { viewer } = await query("query{viewer{login url " + fields + "}}", account);
            if (!viewer?.login) throw new Error("GitHub did not return the signed-in account.");
            if (seen.has(viewer.login.toLowerCase())) continue;
            seen.add(viewer.login.toLowerCase());
            for (const [i, organization] of scopes.entries()) {
                const contribution = viewer["org" + i];
                if (!contribution?.contributionCalendar) throw new Error("GitHub did not return the organization calendar.");
                sources.push({ login: viewer.login, profileUrl: viewer.url, organization: organization.login, url: organization.url, restricted: contribution.restrictedContributionsCount, days: contribution.contributionCalendar.weeks.flatMap(week => week.contributionDays).map(day => ({ date: day.date, count: day.contributionCount })) });
            }
        } catch (error) {
            errors.push("GitHub account activity: " + error.message);
        }
    }
    if (!sources.length) throw new Error(errors.join("\n") || "No GitHub contribution calendars were returned.");
    return { sources, errors, observedAt: new Date().toISOString() };
}

