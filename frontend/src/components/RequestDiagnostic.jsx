import React from 'react';
import { Copy } from 'lucide-react';
import useClipboardCopy from '../hooks/useClipboardCopy';
import './RequestDiagnostic.css';

export default function RequestDiagnostic({ requestId }) {
    if (!requestId) return null;
    return <DiagnosticCopy key={requestId} requestId={requestId} />;
}

function DiagnosticCopy({ requestId }) {
    const { state, available, copy } = useClipboardCopy();
    const pending = state === 'pending';
    const message = pending ? 'Copying…' : state === 'copied' ? 'Copied' : 'Copy unavailable';

    return (
        <span className="request-diagnostic">
            <span>Diagnostic ID: <code>{requestId}</code></span>
            {(available || pending) && <button
                type="button"
                className="request-diagnostic-copy"
                onClick={() => void copy(requestId)}
                aria-label="Copy diagnostic ID"
                aria-busy={pending}
                aria-disabled={pending}
                title="Copy diagnostic ID"
            >
                <Copy size={14} aria-hidden="true" />
            </button>}
            {state !== 'idle' && <span className="request-diagnostic-status" role="status"
                aria-label={`Diagnostic ID copy ${requestId}`} data-copy-state={state}>
                <span>{message}</span>
                {state === 'failed' && <>{' '}<span>Select and copy the diagnostic ID shown above.</span></>}
            </span>}
        </span>
    );
}
