import { describe, expect, it } from 'vitest';
import {
  hashForJobsRoute,
  hashForView,
  parseJobsRoute,
  resolveAppView,
} from './appRoute';

describe('app hash routing', () => {
  it('rejects removed Job Intelligence governance deep links', () => {
    expect(
      resolveAppView(
        '#job-intelligence/company-industries?item=50000000-0000-0000-0000-000000000001',
      ),
    ).toBe('dashboard');
    expect(hashForView('job-intelligence')).toBe('#dashboard');
  });

  it('keeps existing single-segment views and rejects unknown hashes', () => {
    expect(resolveAppView('#jobs')).toBe('jobs');
    expect(resolveAppView('#jobs?skill_ids=python')).toBe('jobs');
    expect(resolveAppView('#unknown')).toBe('dashboard');
  });

  it('round-trips exact Skill codes', () => {
    const hash = hashForJobsRoute({
      skillIds: ['skill:python'],
    });

    expect(hash).toBe('#jobs?skill_ids=skill%3Apython');
    expect(parseJobsRoute(hash)).toEqual({
      skillIds: ['skill:python'],
      sourceSite: '',
    });
  });

  it('round-trips supported source origins alongside exact Skill codes', () => {
    const hash = hashForJobsRoute({ sourceSite: ' Manual ', skillIds: ['python'] });
    expect(hash).toBe('#jobs?skill_ids=python&source_site=manual');
    expect(parseJobsRoute(hash)).toEqual({ skillIds: ['python'], sourceSite: 'manual' });
    expect(parseJobsRoute('#jobs?source_site=unknown')).toEqual({ skillIds: [], sourceSite: '' });
    expect(hashForJobsRoute({ sourceSite: 'unknown' })).toBe('#jobs');
    for (const sourceSite of ['jobsdb', 'ctgoodjobs', 'offertoday', 'manual']) {
      expect(parseJobsRoute(hashForJobsRoute({ sourceSite }))).toEqual({ skillIds: [], sourceSite });
    }
  });

  it('keeps bare Jobs navigation and safely drops invalid route values', () => {
    expect(parseJobsRoute('#jobs')).toEqual({
      skillIds: [],
      sourceSite: '',
    });
    expect(
      parseJobsRoute(
        '#jobs?skill_ids=python%20label&skill_ids=python&skill_ids=python',
      ),
    ).toEqual({ skillIds: ['python'], sourceSite: '' });
    expect(hashForJobsRoute({ skillIds: ['python label'] })).toBe('#jobs');
  });

});
