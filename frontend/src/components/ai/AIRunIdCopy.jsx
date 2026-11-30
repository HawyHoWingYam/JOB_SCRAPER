import { Copy } from 'lucide-react';
import useClipboardCopy from '../../hooks/useClipboardCopy';

export default function AIRunIdCopy({ runId }) {
  const { state: copyState, copy } = useClipboardCopy();

  const pending = copyState === 'pending';
  const message = pending ? 'Copying run UUID…'
    : copyState === 'copied' ? `Copied run UUID ${runId}.`
      : 'Unable to copy the run UUID. Select and copy the UUID shown above.';

  return (
    <div className="ai-run-id-copy">
      <div className="ai-run-id-row">
        <span className="ai-run-id">{runId}</span>
        <button
          type="button"
          className="ai-icon-button ai-run-id-copy-button"
          aria-label={`Copy run UUID ${runId}`}
          aria-busy={pending}
          aria-disabled={pending}
          onClick={() => void copy(runId)}
        >
          <Copy size={14} />
        </button>
      </div>
      {copyState !== 'idle' && (
        <p className="ai-run-id-copy-status" role="status" aria-label={`Run UUID copy ${runId}`}>
          {message}
        </p>
      )}
    </div>
  );
}
