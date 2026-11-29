const ISSUE_LABELS = new Map([
  ['infrastructure_failure', 'Execution issue'],
  ['session_expired', 'Session expired'],
  ['ip_blocked', 'IP blocked by source'],
  ['source_blocked', 'Blocked by source'],
  ['access_denied', 'Access denied by source'],
  ['detail_unavailable', 'Job detail unavailable'],
  ['waf_challenge', 'Source verification required'],
  ['manual_action_required', 'Manual action required'],
]);

export function formatTaskIssueLabel(issue) {
  return issue.code || ISSUE_LABELS.get(issue.issueClass) || 'Task issue';
}
