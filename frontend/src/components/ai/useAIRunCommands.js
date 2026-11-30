import { apiPath } from '../../api/base';
import { apiFetchJson } from '../../api/client';
import useRunCommandRecovery from '../useRunCommandRecovery';
import { decodeAIHistoryRun, decodeAIHistoryRuns, decodeAIRunCommandReceipt } from './aiRunResponses';

export default function useAIRunCommands({ refreshConsole, onAccepted, onRejected }) {
  return useRunCommandRecovery({
    storageKey: 'ai-enrichment-command-review:v1', onAccepted, onRejected,
    sendCommand: async ({ kind, sourceRunId, body, signal }) => {
      const path = kind === 'create' ? '/ai/runs'
        : `/ai/runs/${encodeURIComponent(sourceRunId)}/${kind === 'retry' ? 'retry-failed' : 'stop'}`;
      const payload = await apiFetchJson(apiPath(path), { method: 'POST', signal,
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
      return decodeAIRunCommandReceipt(payload, kind, sourceRunId);
    },
    reviewCommand: async (record, signal) => {
      const targetId = record.kind === 'stop' ? record.sourceRunId : record.returnedRunId || record.sourceRunId;
      const results = await Promise.allSettled([
        refreshConsole(),
        apiFetchJson(apiPath('/ai/runs?limit=20&include_job_ids=false&include_excluded_job_ids=false'), { signal }).then(decodeAIHistoryRuns),
        targetId ? apiFetchJson(apiPath(`/ai/runs/${encodeURIComponent(targetId)}?include_job_ids=false&include_excluded_job_ids=false`), { signal })
          .then(value => decodeAIHistoryRun(value, targetId))
          .catch(error => { if (error.status === 404) return { id: targetId, missing: true }; throw error; }) : Promise.resolve(null),
      ]);
      const failure = results.find(result => result.status === 'rejected');
      if (failure) throw failure.reason;
      if (!results[0].value) throw new Error('Current AI console data is unavailable. Retry checking current runs.');
      return { runs: results[1].value, target: results[2].value };
    },
  });
}
