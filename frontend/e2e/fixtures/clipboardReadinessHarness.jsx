import React, { useEffect, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import RequestDiagnostic from '../../src/components/RequestDiagnostic';
import AIRunIdCopy from '../../src/components/ai/AIRunIdCopy';
import '../../src/index.css';
import '../../src/components/ai/AIEnrichmentPage.css';

const owner = new URLSearchParams(window.location.search).get('owner');
const identity = owner === 'run' ? '00000000-0000-4000-8000-000000000173' : 'first-visible-diagnostic-173';

function Harness() {
  useLayoutEffect(() => { window.__clipboardReadiness?.afterCommit(); }, []);
  // Keep a passive task in both builds, independently of the hook's phase.
  useEffect(() => { window.__clipboardReadiness.passiveRuns += 1; }, []);
  return <main style={{ padding: 16, maxWidth: 800, margin: 'auto' }}>
    <h1>First visible copy action</h1>
    <section aria-label="Copy owner" style={{ padding: 16, border: '1px solid currentColor' }}>
      {owner === 'run' ? <AIRunIdCopy runId={identity} /> : <RequestDiagnostic requestId={identity} />}
    </section>
    <button type="button">Later intentional focus</button>
  </main>;
}

createRoot(document.getElementById('root')).render(<Harness />);
