/**
 * Carries a "report this facility" or "give feedback on this facility" request
 * from the Discover map to the Profile & Support tab, so the form opens with
 * the location pre-selected.
 */
export interface ReportLocationIntent {
  id: number | null;
  name: string;
}

let pendingReportLocation: ReportLocationIntent | null = null;
let pendingFeedbackLocation: ReportLocationIntent | null = null;

export function setPendingReportLocation(intent: ReportLocationIntent): void {
  pendingReportLocation = intent;
}

/** Returns the waiting report request once, then clears it. */
export function consumePendingReportLocation(): ReportLocationIntent | null {
  const intent = pendingReportLocation;
  pendingReportLocation = null;
  return intent;
}

export function setPendingFeedbackLocation(intent: ReportLocationIntent): void {
  pendingFeedbackLocation = intent;
}

/** Returns the waiting feedback request once, then clears it. */
export function consumePendingFeedbackLocation(): ReportLocationIntent | null {
  const intent = pendingFeedbackLocation;
  pendingFeedbackLocation = null;
  return intent;
}
