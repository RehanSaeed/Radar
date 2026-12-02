import { inject, nextTick, reactive, type InjectionKey, type Ref } from "vue";
import {
  prepareEstimateRequest,
  workItemIdentity,
} from "../provider/estimates.mjs";
import { prepareFixRequest } from "../provider/fixes.mjs";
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
import { hideTooltip } from "./tooltip";
import {
  autocompleteSchema,
  completionPlanSchema,
  completionResultSchema,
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
  kind: "estimates" | "fix" | "autocomplete" | "completion";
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
          description: `Send a request to ${chat.name} to review estimated total and remaining work for all ${String(items.length)} linked work items across this chat's PRs. Recorded completed work is preserved. Hours are used only if the project's units are confirmed; unknown estimates must not be invented.`,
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
              ? `Send a request to ${chat.name} to inspect active review threads for PR #${String(row.id)} and address actionable feedback. Comments may include replies and are not necessarily distinct findings. The agent may update the PR and reply to or resolve threads, but will not merge it. The recorded PR head and feedback may change; the agent must recheck them.`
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
        const plan = await request(
          "/completion/prepare",
          completionPlanSchema,
          "POST",
          { url: row.url, expectedHead: row.head },
        );
        actions.busy = false;
        open({
          kind: "completion",
          title: `Complete PR #${String(plan.id)}?`,
          description:
            `${plan.organization} / ${plan.project} / ${plan.repository}: ${plan.title}. Complete ${plan.source} into ${plan.target} at ${plan.head} using merge strategy ${plan.strategy} and the separate Azure CLI avatar sign-in: ${plan.identity}. ` +
            "Azure DevOps will enforce required policies without bypass. The source branch and linked work items will not be changed. " +
            "Radar sends the reviewed commit to Azure DevOps, but stale-head enforcement has not been independently verified. Azure CLI may refresh its sign-in cache.",
          result: "",
          confirmLabel: "Complete PR",
          finished: false,
          returnId: button.id,
          path: "/completion/complete",
          body: { requestId: plan.requestId },
        });
      } catch (error) {
        actions.error = errorMessage(error);
      } finally {
        actions.busy = false;
      }
    },
    async confirm() {
      const dialog = actions.dialog;
      if (!dialog || actions.busy || dialog.finished) return;
      actions.busy = true;
      dialog.result =
        dialog.kind === "completion"
          ? "Requesting completion from Azure DevOps..."
          : dialog.kind === "autocomplete"
            ? "Requesting the update through your Azure DevOps connection..."
            : "Submitting the request to Copilot...";
      try {
        if (dialog.kind === "completion") {
          await request(
            dialog.path,
            completionResultSchema,
            "POST",
            dialog.body,
          );
          dialog.result = "Azure DevOps now reports this PR completed.";
        } else if (dialog.kind === "autocomplete") {
          await request(dialog.path, autocompleteSchema, "POST", dialog.body);
          // Read the confirmed setting rather than guessing from the request.
          state.value = await request("/state", snapshotSchema);
          dialog.result = "Azure DevOps confirmed the auto-complete update.";
        } else {
          const receipt = await request(
            dialog.path,
            receiptSchema,
            "POST",
            dialog.body,
          );
          if (receipt.status !== "submitted")
            throw Error("Copilot did not confirm request submission.");
          if (dialog.kind === "estimates" && receipt.count === undefined)
            throw Error(
              "Copilot did not return the submitted work-item count.",
            );
          dialog.result =
            dialog.kind === "estimates"
              ? `Request submitted for ${String(receipt.count)} work items. This does not confirm estimate updates. The chat will report its results; updated work-item values appear after a dashboard refresh.`
              : "Request submitted. The agent will report its result; status changes appear after a PR refresh.";
        }
      } catch (error) {
        dialog.result =
          errorMessage(error) +
          (dialog.kind === "completion"
            ? " No automatic retry will be made. Check the PR in Azure DevOps before trying again."
            : dialog.kind === "autocomplete"
              ? " No automatic retry will be made. Verify the setting in Azure DevOps before another attempt."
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
export const useActions = () => {
  const actions = inject(actionsKey);
  if (!actions) throw Error("Dashboard actions were not provided.");
  return actions;
};
