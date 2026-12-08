import { inject, nextTick, reactive, type InjectionKey, type Ref } from "vue";
import {
  prepareEstimateRequest,
  workItemIdentity,
} from "../provider/estimates.mjs";
import { prepareFixRequest } from "../provider/fixes.mjs";
import { prepareHumanReviewRequest } from "../provider/review-request.mjs";
import {
  githubReviewUnavailableReason,
  prepareGithubReviewRequest,
} from "../provider/github-review.mjs";
import { prepareSummaryRequest } from "../provider/summaries.mjs";
import { errorMessage, request } from "./client";
import type {
  Chat,
  Column,
  FixKind,
  Row,
  Snapshot,
  WorkItem,
} from "./contracts";
import { completionReason } from "./presentation";
import { githubMergeMethodSchema } from "./github-pr-schema";
import { hideTooltip } from "./tooltip";
import {
  autocompleteSchema,
  completionPlanSchema,
  completionResultSchema,
  publishSchema,
  receiptSchema,
  snapshotSchema,
} from "./schemas";
interface ConfirmationBase {
  /** Confirmation heading describing the exact proposed action. */
  title: string;
  /** Scope and consequences reviewed before explicit confirmation. */
  description: string;
  /** Exact agent request text available for inspection. */
  prompt?: string;
  /** Directly linked recorded work items, preserving unknown estimates. */
  items?: WorkItem[];
  /** Submission result or explicit failure, never an implied work outcome. */
  result: string;
  /** Accessible label naming the operation being confirmed. */
  confirmLabel: string;
  /** Whether delivery has completed and cannot be automatically retried. */
  finished: boolean;
  /** Invoking control to restore focus to after closing. */
  returnId: string;
}
/** Reviewed action state for the confirmation dialog. */
export type Confirmation = ConfirmationBase & {
  /** Local authenticated provider route for the guarded mutation. */
  path: string;
  /** Reviewed request payload, including expected revision or item scope. */
  body: object;
  /** Supported control, icon or issue kind selecting its behavior. */
  kind:
    | "estimates"
    | "fix"
    | "review-request"
    | "summary"
    | "autocomplete"
    | "github-review"
    | "publish"
    | "completion";
  /** One-shot key consumed by an attempted GitHub review request. */
  consumptionKey?: string;
  /** Provider whose terminology, account and styling the confirmation uses. */
  provider?: "azure-devops" | "github";
  /** Deliberately selected GitHub merge method, reviewed before confirmation. */
  mergeMethod?: "merge" | "squash" | "rebase";
};
/** Creates dashboard actions with reviewed confirmations for writes. */
export const createActions = (
  state: Ref<Snapshot | undefined>,
  mutationOpen: Ref<boolean>,
) => {
  const actions = reactive({
    dialog: null as Confirmation | null,
    busy: false,
    error: "",
    messaging:
      document.querySelector<HTMLMetaElement>(
        'meta[name="dashboard-messaging"]',
      )?.content === "true",
    githubReviewAvailable:
      document.querySelector<HTMLMetaElement>(
        'meta[name="github-review-available"]',
      )?.content === "true",
    githubReviewAttempts: new Set<string>(),
    githubReviewAttempted(row: Row) {
      return actions.githubReviewAttempts.has(githubReviewKey(row));
    },
    requestGithubReview(row: Row, button: HTMLButtonElement) {
      try {
        if (!state.value) throw Error("The dashboard has not loaded.");
        if (actions.githubReviewAttempted(row))
          throw Error(
            "Refresh the dashboard before trying this request again.",
          );
        const reason = githubReviewUnavailableReason(
          row,
          actions.githubReviewAvailable,
        );
        if (reason) throw Error(reason);
        const requestId = crypto.randomUUID();
        const prepared = prepareGithubReviewRequest(state.value, {
          prUrl: row.url,
          expectedHead: row.head,
          requestId,
        });
        open({
          kind: "github-review",
          title: `Request a Copilot review for PR #${String(row.id)}?`,
          description: `Ask GitHub Copilot to review ${prepared.source.organization}/${prepared.source.repository}#${String(row.id)} at the recorded PR head. This creates a review request through the selected GitHub account; it does not mean a review is complete.`,
          prompt:
            "GitHub will receive a request for Copilot to review the current pull request. Confirm only if you want to send it.",
          result: "No request is sent until you confirm.",
          path: "/github-review",
          body: prepared.request,
          returnId: button.id,
          confirmLabel: "Request review",
          finished: false,
          consumptionKey: githubReviewKey(row),
        });
      } catch (error) {
        actions.error = errorMessage(error);
      }
    },
    estimates(chat: Chat, items: WorkItem[], button: HTMLButtonElement) {
      try {
        if (!state.value) throw Error("The dashboard has not loaded.");
        const expectedItems = items.map(workItemIdentity);
        const prepared = prepareEstimateRequest(
          state.value,
          chat.url,
          expectedItems,
        );
        open({
          kind: "estimates",
          title: "Ask chat to update estimates?",
          description: `Send a request to ${chat.name} to review estimated total and remaining work for ${String(items.length)} linked Azure DevOps work items across this chat's PRs. Recorded completed work is preserved. Hours are used only if the project's units are confirmed; unknown estimates must not be invented.`,
          prompt: prepared.message,
          items: prepared.items,
          result:
            "This submits a request to the chat; it does not directly edit work items.",
          path: "/estimates",
          body: {
            chatUrl: chat.url,
            expectedItems,
            requestId: crypto.randomUUID(),
          },
          returnId: button.id,
          confirmLabel: "Send request",
          finished: false,
        });
      } catch (error) {
        actions.error = errorMessage(error);
      }
    },
    fix(row: Row, chat: Chat, button: HTMLButtonElement, kind: FixKind) {
      try {
        if (!state.value) throw Error("The dashboard has not loaded.");
        if (kind === "review" && !actions.messaging)
          throw Error("This Copilot host does not expose chat messaging.");
        const input = {
          kind,
          chatUrl: chat.url,
          prUrl: row.url,
          expectedHead: row.head || "",
        };
        const prepared = prepareFixRequest(state.value, input);
        const issue =
          kind === "build"
            ? "broken builds"
            : kind === "conflicts"
              ? "merge conflicts"
              : "review feedback";
        open({
          kind: "fix",
          title: `Ask agent to ${kind === "review" ? "address" : "fix"} ${issue}?`,
          description:
            kind === "review"
              ? `Send a request to ${chat.name} to inspect ${String(row.evidence?.threads?.active)} active review thread${row.evidence?.threads?.active === 1 ? "" : "s"} for PR #${String(row.id)} and address actionable feedback. Comments may include replies and are not necessarily distinct findings. The agent may update the PR and reply to or resolve threads, but will not merge it. Radar rechecks the current ADO head and active feedback before sending; they may still change afterward, so the agent must recheck them too.`
              : `Send a request to ${chat.name} to check and fix ${issue} for PR #${String(row.id)}. The agent will validate its changes and update the existing PR, not merge it.`,
          prompt: prepared.message,
          result:
            "This submits a request; it does not confirm the issue is resolved.",
          path: "/request-fix",
          body: { ...input, requestId: crypto.randomUUID() },
          returnId: button.id,
          confirmLabel: "Send request",
          finished: false,
        });
      } catch (error) {
        actions.error = errorMessage(error);
      }
    },
    requestHumanReview(row: Row, chat: Chat, button: HTMLButtonElement) {
      try {
        if (!state.value) throw Error("The dashboard has not loaded.");
        const input = {
          chatUrl: chat.url,
          prUrl: row.url,
          expectedHead: row.head || "",
        };
        const prepared = prepareHumanReviewRequest(state.value, input);
        const provider =
          row.scope?.provider === "github" ? "GitHub" : "Azure DevOps";
        open({
          kind: "review-request",
          title: "Ask agent to request a human review?",
          description: `Send a request to ${chat.name} to identify an appropriate person using verified ownership or team information, then request their review for PR #${String(row.id)} through ${provider}. The provider may notify the person. No review request is sent until the agent verifies the identity, PR state and permissions; it must report a blocker instead of guessing.`,
          prompt: prepared.message,
          result:
            "This submits a request to the agent; it does not confirm that a reviewer was selected or that the provider sent a review request.",
          path: "/request-review",
          body: { ...input, requestId: crypto.randomUUID() },
          returnId: button.id,
          confirmLabel: "Send request",
          finished: false,
        });
      } catch (error) {
        actions.error = errorMessage(error);
      }
    },
    summary(chat: Chat, button: HTMLButtonElement) {
      try {
        if (!state.value) throw Error("The dashboard has not loaded.");
        const prepared = prepareSummaryRequest(state.value, chat.url);
        open({
          kind: "summary",
          title: "Ask agent for a status and blocker summary?",
          description: `Send a report-only request to ${prepared.chat.name}. It will ask for completed work, remaining work, blockers and next steps; it will not ask the agent to make changes.`,
          prompt: prepared.message,
          result: "",
          confirmLabel: "Send report request",
          finished: false,
          returnId: button.id,
          path: "/request-summary",
          body: {
            chatUrl: prepared.chat.url,
            expectedPrompt: prepared.message,
            requestId: crypto.randomUUID(),
          },
        });
      } catch (error) {
        actions.error = errorMessage(error);
      }
    },
    autocomplete(row: Row, button: HTMLButtonElement) {
      const enabled = row.checks.autocomplete.text !== "On";
      open({
        kind: "autocomplete",
        title: enabled ? "Enable auto-complete?" : "Turn off auto-complete?",
        description:
          `PR #${String(row.id)} — ${row.title}. ` +
          (enabled
            ? "Azure DevOps may merge this PR automatically as soon as its requirements are met. Existing supported completion settings are preserved."
            : "Azure DevOps will no longer automatically complete this PR."),
        result: "",
        confirmLabel: enabled
          ? "Enable auto-complete"
          : "Turn off auto-complete",
        finished: false,
        returnId: button.id,
        path: "/autocomplete",
        body: {
          url: row.url,
          enabled,
          expectedEnabled: !enabled,
          expectedHead: row.head,
        },
      });
    },
    async complete(
      row: Row,
      button: HTMLButtonElement,
      definitions?: Column[],
    ) {
      if (actions.busy || actions.dialog) return;
      const reason = completionReason(row, definitions);
      if (reason) {
        actions.error = reason;
        return;
      }
      actions.busy = true;
      try {
        const github = row.scope?.provider === "github";
        const path = github ? "/github-merge" : "/completion";
        const plan = await request(
          path + "/prepare",
          completionPlanSchema,
          "POST",
          { url: row.url, expectedHead: row.head },
        );
        actions.busy = false;
        open({
          kind: "completion",
          provider: github ? "github" : "azure-devops",
          mergeMethod: github
            ? githubMergeMethodSchema.parse(plan.strategy)
            : undefined,
          title: `${github ? "Merge pull request" : "Complete PR"} #${String(plan.id)}?`,
          description: github
            ? `${plan.organization}/${plan.repository}#${String(plan.id)} — ${plan.title}. Merge ${plan.source} into ${plan.target} at ${plan.head}, signed in to GitHub as ${plan.identity}. Review the merge method below. GitHub will enforce allowed merge methods, repository rules and required reviews/checks without bypass. Radar sends the expected head SHA with the merge request. The source branch will not be deleted; GitHub may close linked issues according to repository settings.`
            : `${plan.organization} / ${plan.project} / ${plan.repository}: ${plan.title}. Complete ${plan.source} into ${plan.target} at ${plan.head} using merge strategy ${plan.strategy} and the separate Azure DevOps sign-in: ${plan.identity}. ` +
              "Azure DevOps will enforce required policies without bypass. The source branch and linked work items will not be changed. " +
              "Radar sends the reviewed commit to Azure DevOps, but stale-head enforcement has not been independently verified. The selected identity may silently renew its sign-in cache.",
          result: "",
          confirmLabel: github ? "Merge pull request" : "Complete PR",
          finished: false,
          returnId: button.id,
          path: path + "/complete",
          body: { requestId: plan.requestId },
        });
      } catch (error) {
        actions.error = errorMessage(error);
      } finally {
        actions.busy = false;
      }
    },
    publish(row: Row, button: HTMLButtonElement) {
      const github = row.scope?.provider === "github";
      open({
        kind: "publish",
        provider: github ? "github" : "azure-devops",
        title: github ? "Mark ready for review?" : "Publish pull request?",
        description:
          `PR #${String(row.id)} — ${row.title}. ` +
          (github
            ? `GitHub will mark this existing draft ready for review using the selected account ${row.scope?.account || "(unavailable)"}. Reviewers may be notified and an existing auto-merge setting may merge the pull request.`
            : "Azure DevOps will publish this existing draft, assign required reviewers, evaluate policies and start voting. Reviewers may be notified, and an existing auto-merge setting may merge the PR.") +
          " This does not change repository visibility. The provider checks permissions. The PR head and draft state are rechecked before the update, but may change between the check and the write.",
        result: "",
        confirmLabel: github ? "Ready for review" : "Publish",
        finished: false,
        returnId: button.id,
        path: "/publish",
        body: { url: row.url, expectedHead: row.head },
      });
    },
    async confirm() {
      const dialog = actions.dialog;
      if (!dialog || actions.busy || dialog.finished) return;
      actions.busy = true;
      if (dialog.kind === "github-review" && dialog.consumptionKey)
        actions.githubReviewAttempts.add(dialog.consumptionKey);
      dialog.result =
        dialog.kind === "completion"
          ? dialog.provider === "github"
            ? "Requesting the merge from GitHub..."
            : "Requesting completion from Azure DevOps..."
          : dialog.kind === "publish"
            ? "Requesting the update through the PR provider..."
            : dialog.kind === "autocomplete"
              ? "Requesting the update through your Azure DevOps connection..."
              : dialog.kind === "github-review"
                ? "Checking GitHub access and requesting the Copilot review..."
                : "Submitting the request to Copilot...";
      try {
        if (dialog.kind === "completion") {
          await request(
            dialog.path,
            completionResultSchema,
            "POST",
            dialog.provider === "github"
              ? { ...dialog.body, mergeMethod: dialog.mergeMethod }
              : dialog.body,
          );
          dialog.result =
            dialog.provider === "github"
              ? "GitHub confirmed this pull request is merged."
              : "Azure DevOps now reports this PR completed.";
          if (dialog.provider === "github") {
            try {
              state.value = await request("/state", snapshotSchema);
            } catch (error) {
              dialog.result += ` Dashboard state could not be reloaded: ${errorMessage(error)}.`;
            }
          }
        } else if (dialog.kind === "autocomplete") {
          await request(dialog.path, autocompleteSchema, "POST", dialog.body);
          // Read the confirmed setting rather than guessing from the request.
          state.value = await request("/state", snapshotSchema);
          dialog.result = "Azure DevOps confirmed the auto-complete update.";
        } else if (dialog.kind === "publish") {
          await request(dialog.path, publishSchema, "POST", dialog.body);
          dialog.result =
            dialog.provider === "github"
              ? "GitHub confirmed the pull request is ready for review. Refresh to update its evidence."
              : "Azure DevOps confirmed the PR is published. Refresh to update its evidence.";
          try {
            state.value = await request("/state", snapshotSchema);
          } catch (error) {
            dialog.result += ` Dashboard state could not be reloaded: ${errorMessage(error)}.`;
          }
        } else {
          const receipt = await request(
            dialog.path,
            receiptSchema,
            "POST",
            dialog.body,
          );
          if (receipt.status !== "submitted")
            throw Error(
              dialog.kind === "github-review"
                ? "GitHub did not confirm the Copilot review request."
                : "Copilot did not confirm request submission.",
            );
          if (dialog.kind === "estimates" && receipt.count === undefined)
            throw Error(
              "Copilot did not return the submitted work-item count.",
            );
          dialog.result =
            dialog.kind === "estimates"
              ? `Request submitted for ${String(receipt.count)} work items. This does not confirm estimate updates. The chat will report its results; updated work-item values appear after a dashboard refresh.`
              : dialog.kind === "review-request"
                ? "Request submitted. The agent has been asked to identify a suitable reviewer using verified ownership or team information and request their review if identity, PR state and permissions are verified. This does not confirm that a review was requested or completed."
                : dialog.kind === "github-review"
                  ? "GitHub accepted the Copilot review request. This does not confirm that a review is complete. Refresh the dashboard to verify the outstanding request."
                  : dialog.kind === "summary"
                    ? "The host accepted the request. This does not mean the agent completed the summary; check the target chat for its report."
                    : "kind" in dialog.body && dialog.body.kind === "review"
                      ? "Request submitted. This does not mean feedback was addressed or threads were resolved. The agent will report its result in the linked chat."
                      : "Request submitted. The agent will report its result; status changes appear after a PR refresh.";
        }
      } catch (error) {
        dialog.result =
          errorMessage(error) +
          (dialog.kind === "completion"
            ? ` No automatic retry will be made. Check the PR in ${dialog.provider === "github" ? "GitHub" : "Azure DevOps"} before trying again.`
            : dialog.kind === "autocomplete" || dialog.kind === "publish"
              ? " No automatic retry will be made. Verify the PR in its provider before another attempt."
              : dialog.kind === "github-review"
                ? " No automatic retry will be made. Verify outstanding reviewers in GitHub and refresh before trying again."
                : " No automatic retry will be made. Check the target chat before sending another request.");
      } finally {
        actions.busy = false;
        dialog.finished = true;
      }
    },
    close() {
      if (actions.busy) return;
      const returnId = actions.dialog?.returnId;
      actions.dialog = null;
      mutationOpen.value = false;
      void nextTick(() => {
        if (returnId)
          document.getElementById(returnId)?.focus({ preventScroll: true });
      });
    },
  });
  const open = (dialog: Confirmation) => {
    if (actions.busy || actions.dialog) return;
    hideTooltip();
    actions.error = "";
    mutationOpen.value = true;
    actions.dialog = dialog;
  };
  return actions;
};
export type Actions = ReturnType<typeof createActions>;
export const actionsKey: InjectionKey<Actions> = Symbol("dashboard actions");
const githubReviewKey = (row: Row) =>
  [row.url, row.head || "", row.observedAt || ""].join("\u0000");
export const useActions = () => {
  const actions = inject(actionsKey);
  if (!actions) throw Error("Dashboard actions were not provided.");
  return actions;
};
