import React, { useEffect, useRef, useState } from 'react';
import { isComposingKeyEvent } from '../../../utils/keyboardComposition';

const STACKED_TABS = '(max-width: 900px)';

export default function BoardSourceTabs({ sourceSites, summaries, selectedSource, labels, idPrefix, onSelect }) {
  const [vertical, setVertical] = useState(() => window.matchMedia?.(STACKED_TABS).matches ?? false);
  const [focusedSource, setFocusedSource] = useState(null);
  const buttons = useRef(new Map());

  useEffect(() => {
    const media = window.matchMedia?.(STACKED_TABS);
    if (!media) return undefined;
    const changed = event => setVertical(event.matches);
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, []);

  const entrySource = sourceSites.includes(focusedSource) ? focusedSource
    : sourceSites.includes(selectedSource) ? selectedSource : sourceSites[0];

  const moveFocus = (event, source) => {
    if (isComposingKeyEvent(event) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const index = sourceSites.indexOf(source);
    let next;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = sourceSites.length - 1;
    else if (event.key === (vertical ? 'ArrowDown' : 'ArrowRight')) next = (index + 1) % sourceSites.length;
    else if (event.key === (vertical ? 'ArrowUp' : 'ArrowLeft')) next = (index + sourceSites.length - 1) % sourceSites.length;
    else return;
    event.preventDefault();
    buttons.current.get(sourceSites[next])?.focus();
  };

  if (!sourceSites.length) return null;
  return (
    <div className="board-source-tabs" role="tablist" aria-label="Task Control Source"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusedSource(null); }}>
      {sourceSites.map(source => {
        const summary = summaries?.find(item => item.sourceSite === source);
        return <button key={source} ref={node => {
          if (node) buttons.current.set(source, node);
          else buttons.current.delete(source);
        }} type="button" role="tab" id={`${idPrefix}-tab-${source}`}
          aria-selected={source === selectedSource} aria-controls={`${idPrefix}-panel-${source}`}
          tabIndex={source === entrySource ? 0 : -1} onFocus={() => setFocusedSource(source)}
          onKeyDown={event => moveFocus(event, source)}
          onClick={() => { if (source !== selectedSource) onSelect(source); }}>
          <strong>{labels[source]}</strong>
          <span>{summary
            ? `${summary.attentionCount > 0 ? `${summary.attentionCount} need attention` : 'No issues'} · ${summary.activeRunCount} running`
            : 'Summary unavailable'}</span>
        </button>;
      })}
    </div>
  );
}
