import { addHours } from "./format";
export function slaDates(submittedAtIso: string, feedbackHours = 48, escalateHours = 72) {
  return { feedback_due_at: addHours(submittedAtIso, feedbackHours), escalate_at: addHours(submittedAtIso, escalateHours) };
}
export function slaState(now: Date, due: string, escalate: string): "ok" | "warn" | "urgent" {
  if (now.getTime() >= new Date(escalate).getTime()) return "urgent";
  if (now.getTime() >= new Date(due).getTime()) return "warn";
  return "ok";
}
