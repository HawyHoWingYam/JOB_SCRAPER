import { describe, expect, it } from 'vitest';

import { summarizeJobBrowserLayer } from './jobBrowserLayerSummary';


describe('Job Browser applied layer summaries', () => {
  it('keeps restored supported hidden filters and zero salary bounds visible without invented units', () => {
    expect(summarizeJobBrowserLayer({ structured_filters: {
      location: 'Hong Kong', region: 'HK', district: 'Central', salary_min: 0, salary_max: 10000,
      skills: ['Python'], technology_ids: ['backend.python'], skill_category_ids: ['languages'],
    } })).toEqual(expect.arrayContaining([
      'Location: Hong Kong', 'Region: HK', 'District: Central', 'Salary minimum: 0', 'Salary maximum: 10000',
      'Skill names: Python', 'Technology codes: backend.python', 'Skill category codes: languages',
    ]));
  });

  it('describes every visible structured filter with facet labels', () => {
    expect(summarizeJobBrowserLayer({
      client_id: 'root',
      text_expression: 'platform engineer',
      structured_filters: {
        source_site: 'jobsdb',
        employment_type_codes: ['full_time'],
        posted_date_from: '2026-07-01',
        experience_years_to: '3',
      },
    }, {
      sources: [{ id: 'jobsdb', label: 'JobsDB' }],
      employment_types: [{ id: 'full_time', label: 'Full-time' }],
    })).toEqual(expect.arrayContaining([
      'Text: platform engineer',
      'Source: JobsDB',
      'Employment Type: Full-time',
      'Posted from: 2026-07-01',
      'Experience: up to 3 years',
    ]));
  });
});
