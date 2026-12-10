import type { Campaign } from "./types.ts";

export type PipelineBadge = {
  code: "passed" | "waiting_qa" | "failed" | "rerunning" | "in_progress";
  label: string;
};

/** Explicit pipeline badge for list + detail UI. */
export function pipelineBadge(c: Campaign): PipelineBadge {
  if (c.gate === "passed" && c.overall === "PASS") {
    return { code: "passed", label: "PIPELINE PASSED" };
  }
  if (c.gate === "failed" || c.autoOverall === "FAIL" || c.overall === "FAIL") {
    return { code: "failed", label: "PIPELINE FAILED" };
  }
  if (c.readyAt && c.readyDispatch && !c.readyDispatch.ok) {
    return { code: "failed", label: "RE-RUN FAILED" };
  }
  if (c.readyAt && c.gate === "manuals_pending") {
    return { code: "rerunning", label: "RE-RUNNING GATE" };
  }
  if (c.gate === "manuals_pending") {
    return { code: "waiting_qa", label: "WAITING FOR QA" };
  }
  return { code: "in_progress", label: "IN PROGRESS" };
}
