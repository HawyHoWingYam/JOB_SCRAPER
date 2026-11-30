import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import RequestDiagnostic from '../../src/components/RequestDiagnostic';
import '../../src/index.css';

function Harness() {
  const [id, setId] = useState('diagnostic-first-opaque/value+request-2026-10-11');
  const [draft, setDraft] = useState('diagnostic-second-opaque/value+request-2026-10-11');
  return <main style={{ padding: 16, maxWidth: 800, margin: 'auto' }}>
    <h1>Diagnostic copy contract</h1>
    <section aria-label="Diagnostic owner" style={{ border: '1px solid currentColor', padding: 16, marginBlock: 16 }}>
      <p>Controlled request failure</p>
      <RequestDiagnostic requestId={id} />
    </section>
    <label style={{ display: 'block' }}>Replacement ID <input aria-label="Replacement ID" value={draft}
      onChange={event => setDraft(event.target.value)} style={{ maxWidth: '100%' }} /></label>
    <button type="button" onClick={() => setId(draft)}>Replace diagnostic ID</button>{' '}
    <button type="button" onClick={() => setId(null)}>Remove diagnostic ID</button>{' '}
    <button type="button">Later intentional focus</button>
  </main>;
}

createRoot(document.getElementById('root')).render(<Harness />);
