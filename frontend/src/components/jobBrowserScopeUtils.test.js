import { describe, expect, it } from 'vitest';

import {
  createEmptyJobBrowserLayer,
  replaceLayerInScope,
  restoredDraftsAreEqual,
} from './jobBrowserScopeUtils';


describe('Job Browser scope transitions', () => {
  it('matches complete normalized criteria only within the same restored draft base', () => {
    const base = { layers: [createEmptyJobBrowserLayer('first'), createEmptyJobBrowserLayer('second')] };
    const left = { base, scope: base, layer: base.layers[0], mode: 'lexical' };
    const scope = replaceLayerInScope(base, 'second', { ...base.layers[1], structured_filters: { salary_min: 0 } });
    const equivalent = replaceLayerInScope(base, 'second', { ...base.layers[1], structured_filters: { salary_min: '0' } });
    expect(restoredDraftsAreEqual({ ...left, scope }, { ...left, scope: equivalent })).toBe(true);
    expect(restoredDraftsAreEqual(left, { ...left, base: { ...base } })).toBe(false);
  });

  it.each(['scope', 'layer', 'mode'])('preserves a later changed restored %s', field => {
    const base = { layers: [createEmptyJobBrowserLayer('first'), createEmptyJobBrowserLayer('second')] };
    const captured = { base, scope: base, layer: base.layers[0], mode: 'lexical' };
    const changed = { ...captured, [field]: field === 'mode' ? 'semantic'
      : field === 'layer' ? base.layers[1]
        : replaceLayerInScope(base, 'second', { ...base.layers[1], text_expression: 'later criteria' }) };
    expect(restoredDraftsAreEqual(changed, captured)).toBe(false);
    expect(restoredDraftsAreEqual(null, captured)).toBe(false);
  });

  it('edits one applied layer in place without losing hidden governed fields', () => {
    const root = createEmptyJobBrowserLayer('root');
    root.structured_filters.skill_ids = ['python'];
    root.structured_filters.technology_ids = ['react'];
    root.structured_filters.salary_min = '30000';
    const refinement = createEmptyJobBrowserLayer('refine-1');
    refinement.structured_filters.employment_type_codes = ['full_time'];
    const edited = {
      ...root,
      text_expression: 'platform engineer',
      structured_filters: {
        ...root.structured_filters,
        source_classification_ids: ['jobsdb:technology.backend'],
      },
    };

    const scope = replaceLayerInScope(
      { layers: [root, refinement] },
      'root',
      edited,
    );

    expect(scope.layers.map((layer) => layer.client_id)).toEqual([
      'root',
      'refine-1',
    ]);
    expect(scope.layers[0]).toEqual(expect.objectContaining({
      text_expression: 'platform engineer',
      structured_filters: expect.objectContaining({
        skill_ids: ['python'],
        technology_ids: ['react'],
        salary_min: '30000',
        source_classification_ids: ['jobsdb:technology.backend'],
      }),
    }));
    expect(scope.layers[1].structured_filters.employment_type_codes).toEqual([
      'full_time',
    ]);
  });
});
