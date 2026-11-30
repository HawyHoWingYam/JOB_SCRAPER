export class ControlPayloadError extends Error {
  constructor(path, message) {
    super(`Invalid Crawl Control response at ${path}: ${message}`);
    this.name = 'ControlPayloadError';
    this.path = path;
  }
}

function object(value, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ControlPayloadError(path, 'expected object');
  }
  return value;
}

function string(value, path) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new ControlPayloadError(path, 'expected non-empty string');
  }
  return value;
}

function integer(value, path, { minimum = 0 } = {}) {
  if (!Number.isInteger(value) || value < minimum) {
    throw new ControlPayloadError(path, `expected integer >= ${minimum}`);
  }
  return value;
}

function boolean(value, path) {
  if (typeof value !== 'boolean') {
    throw new ControlPayloadError(path, 'expected boolean');
  }
  return value;
}

function list(value, path) {
  if (!Array.isArray(value)) throw new ControlPayloadError(path, 'expected array');
  return value;
}

function decodeDiagnostic(value, path) {
  const row = object(value, path);
  return {
    code: string(row.code, `${path}.code`),
    message: string(row.message, `${path}.message`),
    context: object(row.context, `${path}.context`),
  };
}

function decodeDiagnostics(value, path) {
  return list(value, path).map((item, index) => decodeDiagnostic(item, `${path}[${index}]`));
}

export function decodeSourceClassifications(value) {
  const row = object(value, '$');
  const sourceSite = string(row.source_site, '$.source_site');
  const seenIds = new Set();
  return {
    sourceSite,
    classifications: list(row.classifications, '$.classifications').map((item, index) => {
      const classification = object(item, `$.classifications[${index}]`);
      const id = string(classification.id, `$.classifications[${index}].id`);
      if (!id.startsWith(`${sourceSite}:`)) {
        throw new ControlPayloadError(`$.classifications[${index}].id`, 'expected Source-qualified ID');
      }
      if (seenIds.has(id)) {
        throw new ControlPayloadError(`$.classifications[${index}].id`, 'duplicate Source classification ID');
      }
      seenIds.add(id);
      return {
        id,
        label: string(classification.label, `$.classifications[${index}].label`),
        nativeId: string(classification.native_id, `$.classifications[${index}].native_id`),
        active: boolean(classification.active, `$.classifications[${index}].active`),
      };
    }),
  };
}

function decodeReadiness(value, path) {
  const row = object(value, path);
  return {
    status: string(row.status, `${path}.status`),
    checkedAt: string(row.checked_at, `${path}.checked_at`),
    blockingErrors: decodeDiagnostics(row.blocking_errors, `${path}.blocking_errors`),
    capabilities: object(row.capabilities, `${path}.capabilities`),
  };
}

export function decodeAutomation(value, path = '$') {
  const row = object(value, path);
  const snapshot = object(row.snapshot, `${path}.snapshot`);
  const configuration = object(snapshot.configuration, `${path}.snapshot.configuration`);
  const scope = object(configuration.scope, `${path}.snapshot.configuration.scope`);
  return {
    id: string(snapshot.automation_id, `${path}.snapshot.automation_id`),
    lifecycleState: string(snapshot.lifecycle_state, `${path}.snapshot.lifecycle_state`),
    configuration,
    sourceSite: string(scope.source_site, `${path}.snapshot.configuration.scope.source_site`),
    createdAt: string(row.created_at, `${path}.created_at`),
    updatedAt: string(row.updated_at, `${path}.updated_at`),
    nextRunAt: row.next_run_at == null ? null : string(row.next_run_at, `${path}.next_run_at`),
  };
}

export function decodeAutomationReview(value) {
  const row = object(value, '$');
  return {
    inputFingerprint: string(row.input_fingerprint, '$.input_fingerprint'),
    automationId: row.automation_id == null ? null : string(row.automation_id, '$.automation_id'),
    authoredScope: object(row.authored_scope, '$.authored_scope'),
    resolvedScope: object(row.resolved_scope, '$.resolved_scope'),
    listingWorkload: row.listing_workload == null ? null : object(row.listing_workload, '$.listing_workload'),
    detailPreview: row.detail_preview == null ? null : object(row.detail_preview, '$.detail_preview'),
    scheduleSummary: object(row.schedule_summary, '$.schedule_summary'),
    readiness: decodeReadiness(row.readiness, '$.readiness'),
    warnings: decodeDiagnostics(row.warnings, '$.warnings'),
    before: row.before == null ? null : decodeAutomation(row.before, '$.before'),
  };
}

export function decodeDispatchPreparation(value) {
  const row = object(value, '$');
  const plan = object(row.plan, '$.plan');
  const content = object(plan.content, '$.plan.content');
  return {
    planId: string(plan.plan_id, '$.plan.plan_id'),
    state: string(plan.state, '$.plan.state'),
    planFingerprint: string(plan.plan_fingerprint, '$.plan.plan_fingerprint'),
    confirmationToken: row.confirmation_token == null ? null : string(row.confirmation_token, '$.confirmation_token'),
    expiresAt: string(plan.expires_at, '$.plan.expires_at'),
    detailTargetCount: integer(plan.detail_target_count, '$.plan.detail_target_count'),
    content,
    readiness: decodeReadiness(plan.readiness, '$.plan.readiness'),
    targets: list(plan.targets, '$.plan.targets'),
  };
}

export function decodeDispatchResult(value) {
  const row = object(value, '$');
  const plan = object(row.plan, '$.plan');
  const run = object(row.run, '$.run');
  return {
    planId: string(plan.plan_id, '$.plan.plan_id'),
    crawlJobId: string(run.crawl_job_id, '$.run.crawl_job_id'),
    status: string(run.status, '$.run.status'),
    run,
  };
}

export function decodeCrawlJob(value) {
  const row = object(value, '$');
  return {
    id: string(row.id || row.crawl_job_id, '$.id'),
    status: string(row.status, '$.status'),
    progress: object(row.progress || {}, '$.progress'),
  };
}
