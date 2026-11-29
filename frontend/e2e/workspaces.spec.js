import { expect, test } from '@playwright/test';

function createMockWorkspaceState(options = {}) {
  const alertsEnabled = Boolean(options.alertsEnabled);

  const industries = [
    {
      code: 'tech_software',
      label_en: 'Technology & Software',
      label_zh_hk: '科技與軟件',
      children: [
        {
          code: 'tech_enterprise_saas',
          label_en: 'Enterprise Software & SaaS',
          label_zh_hk: '企業軟件與 SaaS',
        },
        {
          code: 'tech_ai_data',
          label_en: 'AI, Data & Cloud',
          label_zh_hk: '人工智能、數據與雲端',
        },
      ],
    },
    {
      code: 'fintech_financial_services',
      label_en: 'FinTech & Financial Services',
      label_zh_hk: '金融科技與金融服務',
      children: [
        {
          code: 'fintech_payments',
          label_en: 'Digital Payments & Wallets',
          label_zh_hk: '數碼支付與電子錢包',
        },
      ],
    },
    {
      code: 'recruitment_staffing',
      label_en: 'Recruitment & Staffing',
      label_zh_hk: '招聘與人力資源',
      children: [
        {
          code: 'recruit_executive_search',
          label_en: 'Executive Search & Headhunting',
          label_zh_hk: '高管獵頭與人才搜尋',
        },
      ],
    },
  ];

  const jobs = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      job_id: 'jobsdb:8001',
      title: 'Staff Python Platform Engineer',
      company_id: 'aaaa1111-1111-4111-8111-111111111111',
      company_name: 'FinCore Labs',
      location: 'Central, Hong Kong',
      country_code: 'HK',
      source_site: 'jobsdb',
      job_origin: 'source',
      origin: 'source',
      employer_kind: 'direct',
      effective_salary_currency: 'HKD',
      currency_inferred: true,
      normalized_monthly_salary_min: 65000,
      normalized_monthly_salary_max: 85000,
      posted_date: '2026-06-15T00:00:00Z',
      ai_summary: 'Leads Python distributed trading data pipelines across HK and SG.',
      skills: ['Python', 'PostgreSQL'],
      alternate_sources: [
        {
          id: 'dup-1',
          job_id: 'jobstreet_sg:9901',
          source_site: 'jobstreet_sg',
          country_code: 'SG',
          title: 'Staff Python Platform Engineer',
          original_job_url: 'https://sg.jobstreet.com/job/9901',
          similarity: 0.94,
        },
      ],
      description: '<p>Build resilient <strong>Python</strong> distributed services.</p>',
      original_job_url: 'https://hk.jobsdb.com/job/8001',
      created_at: '2026-06-15T00:00:00Z',
      updated_at: '2026-06-16T00:00:00Z',
      enrichment_eligibility: 'pending',
      job_intelligence_freshness: 'current',
      manual_editable: false,
      skill_state: {
        job_id: '11111111-1111-4111-8111-111111111111',
        skills: [
          { code: 'python', name: 'Python', confidence: 0.96, mention_count: 3, provenance: {}, source: 'ai' },
          { code: 'postgresql', name: 'PostgreSQL', confidence: 0.9, mention_count: 2, provenance: {}, source: 'ai' },
        ],
      },
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      job_id: 'social_post:li-42',
      title: 'Founding AI Engineer (Hiring Direct)',
      company_id: 'bbbb2222-2222-4222-8222-222222222222',
      company_name: 'Harbour AI',
      location: 'Marina Bay, Singapore',
      country_code: 'SG',
      source_site: 'linkedin',
      job_origin: 'social_post',
      origin: 'social_post',
      employer_kind: 'direct',
      effective_salary_currency: 'SGD',
      currency_inferred: false,
      normalized_monthly_salary_min: 11000,
      normalized_monthly_salary_max: 14500,
      posted_date: '2026-06-18T00:00:00Z',
      ai_summary: 'Build production RAG pipelines with the CTO.',
      skills: ['TypeScript', 'Python'],
      hiring_contact_evidence: {
        author_name: 'Alex Chan',
        author_headline: 'CTO & Co-Founder at Harbour AI',
        author_profile_url: 'https://www.linkedin.com/in/alex-chan-cto',
        post_url: 'https://www.linkedin.com/feed/update/urn:li:activity:999',
        application_cta: 'DM Alex on LinkedIn or email jobs@harbour.ai.',
      },
      description: '<p>Join our small engineering team building vertical AI agents.</p>',
      created_at: '2026-06-18T00:00:00Z',
      updated_at: '2026-06-18T00:00:00Z',
      enrichment_eligibility: 'pending',
      job_intelligence_freshness: 'not_enriched',
      manual_editable: false,
    },
  ];

  const companies = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      company_id: '998877',
      name: 'Acme Cloud HK',
      canonical_employer_id: 'ce-acme-cloud',
      canonical_employer_name: 'Acme Cloud',
      employer_kind: 'direct',
      source_site: 'jobsdb',
      grouped_sources: ['jobsdb', 'jobstreet_sg'],
      countries: ['HK', 'SG'],
      location: 'Central, Hong Kong',
      website: 'https://acmecloud.example.com',
      primary_industry_code: 'tech_enterprise_saas',
      primary_industry_label: 'Enterprise Software & SaaS',
      primary_industry_label_zh_hk: '企業軟件與 SaaS',
      industry_override_by_operator: false,
      employer_kind_override_by_operator: false,
      job_count: 14,
      ai_description: 'Enterprise cloud infrastructure and SaaS platform.',
      ai_description_updated_at: '2026-11-28T10:00:00Z',
      created_at: '2026-11-20T00:00:00Z',
      updated_at: '2026-11-28T10:00:00Z',
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      company_id: 'jobstreet_sg:998877',
      name: 'Acme Cloud SG',
      canonical_employer_id: 'ce-acme-cloud',
      canonical_employer_name: 'Acme Cloud',
      employer_kind: 'direct',
      source_site: 'jobstreet_sg',
      grouped_sources: ['jobsdb', 'jobstreet_sg'],
      countries: ['HK', 'SG'],
      location: 'Raffles Place, Singapore',
      website: 'https://acmecloud.example.com',
      primary_industry_code: 'tech_enterprise_saas',
      primary_industry_label: 'Enterprise Software & SaaS',
      primary_industry_label_zh_hk: '企業軟件與 SaaS',
      industry_override_by_operator: false,
      employer_kind_override_by_operator: false,
      job_count: 8,
      ai_description: null,
      ai_description_updated_at: null,
      created_at: '2026-11-21T00:00:00Z',
      updated_at: '2026-11-28T10:00:00Z',
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      company_id: 'ctgoodjobs:mp-001',
      name: 'Michael Page',
      canonical_employer_id: 'ce-michael-page',
      canonical_employer_name: 'Michael Page',
      employer_kind: 'agency',
      source_site: 'ctgoodjobs',
      grouped_sources: ['ctgoodjobs', 'linkedin'],
      countries: ['HK', 'SG'],
      location: 'Admiralty, Hong Kong',
      primary_industry_code: 'recruit_executive_search',
      primary_industry_label: 'Executive Search & Headhunting',
      primary_industry_label_zh_hk: '高管獵頭與人才搜尋',
      industry_override_by_operator: false,
      employer_kind_override_by_operator: false,
      job_count: 31,
      ai_description: null,
      ai_description_updated_at: null,
      created_at: '2026-11-22T00:00:00Z',
      updated_at: '2026-11-28T10:00:00Z',
    },
  ];

  const offerTodayKeywords = [
    {
      id: 'ot-kw-1',
      classification_id: 'offertoday:it',
      classification_label: 'Information Technology',
      keyword: 'cloud engineer',
      normalized_keyword: 'cloud engineer',
      enabled: true,
      notes: 'Core HK cloud role',
      last_new_job_ids: 14,
      last_duplicate_rate: 0.2,
      last_run_at: '2026-11-28T09:00:00Z',
      updated_at: '2026-11-28T09:00:00Z',
    },
  ];

  const linkedInKeywords = [
    {
      id: 'li-kw-1',
      classification_id: 'linkedin:it',
      classification_label: 'Information Technology',
      keyword: 'platform engineer',
      normalized_keyword: 'platform engineer',
      enabled: true,
      notes: 'LinkedIn HK/SG sweep',
      last_new_job_ids: 22,
      last_duplicate_rate: 0.15,
      last_run_at: '2026-11-28T11:00:00Z',
      updated_at: '2026-11-28T11:00:00Z',
    },
  ];

  const aiRuns = [
    {
      id: 'run-active-batch',
      status: 'completed',
      total_items: 50,
      pending_items: 0,
      completed_items: 50,
      failed_items: 0,
      excluded_items: 0,
      execution_mode: 'batch',
      provider_batch_id: 'msgbatch_01XYZ',
      prefect_flow_run_id: 'pf-flow-101',
      prefect_ui_url: 'http://127.0.0.1:4200/runs/flow-run/pf-flow-101',
      current_job_title: 'Staff Python Platform Engineer',
    },
  ];

  const leads = [
    {
      id: 'lead-1',
      post_id: 'post-1',
      activity_urn: 'urn:li:activity:123456',
      provider: 'linkedin_posts',
      role_index: 0,
      status: 'pending_review',
      confidence: 0.92,
      title: 'Senior Backend Engineer',
      company_name: 'Acme Cloud',
      matched_company_id: null,
      matched_canonical_employer_id: null,
      matched_employer_kind: 'direct',
      matched_employer_name: 'Acme Cloud',
      location: 'Central, Hong Kong',
      country_code: 'HK',
      description: 'Building distributed Python and Go services.',
      salary_range: 'HKD 65,000 - 80,000',
      salary_min: 65000,
      salary_max: 80000,
      salary_currency: 'HKD',
      employment_type_codes: ['full_time'],
      experience_min_years: 5,
      experience_max_years: 8,
      hiring_contact_evidence: {
        author_name: 'Grace Wong',
        author_headline: 'VP of Engineering at Acme Cloud',
        author_profile_url: 'https://linkedin.com/in/grace-wong',
        post_url: 'https://linkedin.com/feed/update/urn:li:activity:123456',
        application_cta: 'DM Grace or email jobs@acmecloud.hk',
      },
      operator_edited_fields: [],
      promoted_job_id: null,
      auto_promoted: false,
      published_at: '2026-11-28T08:00:00Z',
      created_at: '2026-11-28T09:00:00Z',
      updated_at: '2026-11-28T09:00:00Z',
      reviewed_at: null,
    },
    {
      id: 'lead-2',
      post_id: 'post-2',
      activity_urn: 'urn:li:activity:789012',
      provider: 'linkedin_posts',
      role_index: 0,
      status: 'pending_review',
      confidence: 0.84,
      title: 'Cloud Architect',
      company_name: 'Talent Partners HK',
      matched_company_id: '33333333-3333-4333-8333-333333333333',
      matched_canonical_employer_id: 'ce-michael-page',
      matched_employer_kind: 'agency',
      matched_employer_name: 'Talent Partners HK',
      location: 'Singapore',
      country_code: 'SG',
      description: 'Client role in fintech.',
      salary_range: 'SGD 10,000 - 13,000',
      salary_min: 10000,
      salary_max: 13000,
      salary_currency: 'SGD',
      employment_type_codes: ['full_time'],
      experience_min_years: 6,
      experience_max_years: null,
      hiring_contact_evidence: {
        author_name: 'Alex Tan',
        author_headline: 'Principal Recruiter at Talent Partners',
        author_profile_url: 'https://linkedin.com/in/alex-tan',
        post_url: 'https://linkedin.com/feed/update/urn:li:activity:789012',
        application_cta: 'Send CV to alex@talentpartners.sg',
      },
      operator_edited_fields: [],
      promoted_job_id: null,
      auto_promoted: false,
      published_at: '2026-11-28T07:00:00Z',
      created_at: '2026-11-28T07:30:00Z',
      updated_at: '2026-11-28T07:30:00Z',
      reviewed_at: null,
    },
  ];

  const pacingItems = [
    {
      source_site: 'jobsdb',
      interval_min_seconds: 1,
      interval_max_seconds: 3,
      burst_size: 20,
      burst_pause_seconds: 30,
    },
    {
      source_site: 'jobstreet_sg',
      interval_min_seconds: 1.5,
      interval_max_seconds: 3.5,
      burst_size: 20,
      burst_pause_seconds: 30,
    },
    {
      source_site: 'ctgoodjobs',
      interval_min_seconds: 2,
      interval_max_seconds: 4,
      burst_size: 15,
      burst_pause_seconds: 40,
    },
    {
      source_site: 'offertoday',
      interval_min_seconds: 1,
      interval_max_seconds: 2,
      burst_size: 25,
      burst_pause_seconds: 25,
    },
    {
      source_site: 'linkedin',
      interval_min_seconds: 2,
      interval_max_seconds: 5,
      burst_size: 10,
      burst_pause_seconds: 60,
    },
  ];

  const proxyPolicy = {
    residential_gateway_configured: true,
    sticky_ttl_minutes: 25,
    quarantine_minutes_challenge: 30,
    quarantine_minutes_network: 10,
    sources: {
      jobsdb: {
        source_site: 'jobsdb',
        mode: 'sticky_session',
        allowed_modes: ['direct', 'sticky_session'],
        configured: true,
        endpoint: 'http://gw.proxy.local:8080',
        active_lease_count: 2,
        quarantined_lease_count: 0,
        quarantined_total: 1,
      },
      jobstreet_sg: {
        source_site: 'jobstreet_sg',
        mode: 'sticky_session',
        allowed_modes: ['direct', 'sticky_session'],
        configured: true,
        endpoint: 'http://gw.proxy.local:8080',
        active_lease_count: 1,
        quarantined_lease_count: 0,
        quarantined_total: 0,
      },
      linkedin: {
        source_site: 'linkedin',
        mode: 'rotating_request',
        allowed_modes: ['direct', 'rotating_request'],
        configured: true,
        endpoint: 'http://gw.proxy.local:8080',
        active_lease_count: 4,
        quarantined_lease_count: 1,
        quarantined_total: 3,
      },
      offertoday: {
        source_site: 'offertoday',
        mode: 'direct_or_static_only',
        allowed_modes: ['direct', 'direct_or_static_only'],
        configured: false,
        rotating_pool_forbidden: true,
        endpoint: null,
        active_lease_count: 0,
        quarantined_lease_count: 0,
        quarantined_total: 0,
      },
    },
  };

  let autoPromote = false;

  const recorded = {
    jobSearchPayloads: [],
    manualJobPayloads: [],
    companyClassificationPatches: [],
    keywordPatches: [],
    keywordPosts: [],
    politePresetPosts: [],
    aiRunPosts: [],
    leadPromotes: [],
    leadDismisses: [],
    aiSettingsPuts: [],
  };

  const makeAiSettings = () => ({
    persisted_config: {
      llm_provider: 'anthropic',
      company_llm_provider: 'gemini',
      ai_enrichment_run_concurrency: 5,
      company_ai_enrichment_run_concurrency: 3,
      auto_promote_high_confidence_leads: autoPromote,
      anthropic: {
        model: 'claude-sonnet-4-5',
        base_url: 'https://api.anthropic.com',
        has_api_key: true,
        api_key_preview: 'sk-a••••1234',
        api_key_unreadable: false,
      },
      company_gemini: {
        model: 'gemini-2.5-flash',
        has_api_key: true,
        api_key_preview: 'AIza••••9876',
        api_key_unreadable: false,
      },
    },
    effective_config: {
      llm_provider: 'anthropic',
      company_llm_provider: 'gemini',
      ai_enrichment_run_concurrency: 5,
      company_ai_enrichment_run_concurrency: 3,
      auto_promote_high_confidence_leads: autoPromote,
      anthropic: {
        model: 'claude-sonnet-4-5',
        base_url: 'https://api.anthropic.com',
        has_api_key: true,
      },
      company_gemini: {
        model: 'gemini-2.5-flash',
        has_api_key: true,
        api_key_preview: 'AIza••••9876',
      },
    },
    runtime_status: {
      is_ready: true,
      requires_test: false,
      provider: 'anthropic',
      model: 'claude-sonnet-4-5',
    },
    company_runtime_status: {
      is_ready: true,
      requires_test: false,
      provider: 'gemini',
      model: 'gemini-2.5-flash',
      web_search: { available: true, reason: null, last_test_status: 'passed' },
    },
  });

  const makeBoard = (sourceSite) => ({
    selected_source: sourceSite,
    all_clear: !alertsEnabled,
    refreshed_at: '2026-11-29T07:30:00Z',
    source_summaries: [
      { source_site: 'jobsdb', state: 'all_clear', active_run_count: 0, attention_count: 0, upcoming_count: 1 },
      { source_site: 'jobstreet_sg', state: 'all_clear', active_run_count: 0, attention_count: 0, upcoming_count: 1 },
      { source_site: 'ctgoodjobs', state: 'all_clear', active_run_count: 0, attention_count: 0, upcoming_count: 0 },
      { source_site: 'offertoday', state: 'all_clear', active_run_count: 0, attention_count: 0, upcoming_count: 0 },
      { source_site: 'linkedin', state: 'all_clear', active_run_count: 0, attention_count: 0, upcoming_count: 1 },
    ],
    needs_attention: [],
    active_runs: [],
    upcoming: [
      {
        automation_id: 'auto-1',
        name: `Morning ${sourceSite} sweep`,
        source_site: sourceSite,
        crawl_phase: 'listing',
        crawl_mode: 'headless',
        lifecycle_state: 'active',
        authored_scope: { source_site: sourceSite, mode: 'all', classification_ids: [] },
        resolved_scope_summary: { selected_classification_count: 3, query_target_count: 3 },
        schedule: {
          cron_expression: '0 4 * * *',
          human_summary: 'Every day at 04:00',
          timezone: 'Asia/Hong_Kong',
          next_run_at: '2026-11-30T04:00:00+08:00',
        },
        created_at: '2026-11-01T00:00:00Z',
        updated_at: '2026-11-28T00:00:00Z',
        actions: [
          { action: 'run_now', enabled: true },
          { action: 'pause', enabled: true },
          { action: 'edit', enabled: true },
          { action: 'archive', enabled: true },
        ],
      },
    ],
    archived_automations: [],
  });

  return {
    alertsEnabled,
    industries,
    jobs,
    companies,
    offerTodayKeywords,
    linkedInKeywords,
    aiRuns,
    leads,
    pacingItems,
    proxyPolicy,
    recorded,
    getAutoPromote: () => autoPromote,
    setAutoPromote: (val) => {
      autoPromote = Boolean(val);
    },
    makeAiSettings,
    makeBoard,
  };
}

async function installMockApi(page, options = {}) {
  const state = createMockWorkspaceState(options);
  const politePresetsBySource = {
    jobsdb: { interval_min_seconds: 4, interval_max_seconds: 8, burst_size: 10, burst_pause_seconds: 60 },
    jobstreet_sg: { interval_min_seconds: 4, interval_max_seconds: 8, burst_size: 10, burst_pause_seconds: 60 },
    ctgoodjobs: { interval_min_seconds: 3.5, interval_max_seconds: 7, burst_size: 12, burst_pause_seconds: 60 },
    linkedin: { interval_min_seconds: 5, interval_max_seconds: 10, burst_size: 8, burst_pause_seconds: 90 },
    offertoday: { interval_min_seconds: 2.5, interval_max_seconds: 5, burst_size: 15, burst_pause_seconds: 45 },
  };

  await page.route('http://127.0.0.1:47652/**', async (route) => {
    const reqUrl = new URL(route.request().url());
    const pathname = reqUrl.pathname;
    if (pathname === '/health') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          total_sessions: 0,
          live_sessions: 0,
          stale_sessions: 0,
        }),
      });
    }
    if (pathname === '/manual-actions/open-browser') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          browser_channel: 'msedge',
          browser_profile_path: '/tmp/profile',
          blocked_url: 'https://hk.jobsdb.com/jobs',
          debug_port: 9222,
          status: 'live',
        }),
      });
    }
    if (pathname === '/manual-actions/reuse-status') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ available: true, debug_port: 9222, status: 'live' }),
      });
    }
    if (pathname === '/manual-actions/close-profile-windows') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ matched_processes: 1, closed_processes: 1 }),
      });
    }
    return route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ detail: 'Unhandled helper route' }),
    });
  });

  await page.route(
    (url) => url.pathname === '/api' || url.pathname.startsWith('/api/'),
    async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const method = request.method().toUpperCase();

    let body = {};
    const rawBody = request.postData();
    if (rawBody && rawBody.trim().startsWith('{')) {
      try {
        body = JSON.parse(rawBody);
      } catch {
        body = {};
      }
    }

    const fulfillJson = (payload, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'X-Request-ID': 'req-e2e-001' },
        body: payload === null ? 'null' : JSON.stringify(payload),
      });

    // Overview & Capabilities
    if (pathname === '/api/stats/overview') {
      return fulfillJson({
        total_jobs: 1420,
        enriched_jobs: 1180,
        eligible_enriched_jobs: 1150,
        ai_eligible_jobs: 1300,
        ineligible_jobs: 120,
        pending_enrichment: 150,
      });
    }

    if (pathname === '/api/stats/skills') {
      return fulfillJson({
        processed_total: 1180,
        matched_job_total: 1038,
        match_coverage: 88,
        skills: [
          { code: 'python', name: 'Python', category: 'Programming', count: 420, prevalence: 36, dashboard_bucket: 'Programming' },
          { code: 'typescript', name: 'TypeScript', category: 'Programming', count: 310, prevalence: 26, dashboard_bucket: 'Programming' },
        ],
      });
    }

    if (pathname === '/api/capabilities') {
      return fulfillJson({
        search: {
          lexical: { available: true, reason: null },
          semantic: { available: true, reason: null },
          hybrid: { available: true, reason: null },
        },
        ai: {
          jobs: { available: true, is_ready: true },
          companies: {
            available: true,
            is_ready: true,
            web_search: { available: true, reason: null },
          },
        },
        orchestration: {
          enabled: true,
          available: true,
          running: true,
          status: 'healthy',
          api_url: 'http://prefect-server:4200/api',
          ui_url: 'http://127.0.0.1:4200',
        },
        proxy_policy: state.proxyPolicy,
      });
    }

    // Jobs workspace
    if (pathname === '/api/jobs/search/facets' && method === 'POST') {
      return fulfillJson({
        sources: [
          { id: 'jobsdb', label: 'JobsDB', count: 650, is_selectable: true, order: 0 },
          { id: 'jobstreet_sg', label: 'JobStreet SG', count: 380, is_selectable: true, order: 1 },
          { id: 'ctgoodjobs', label: 'CTgoodjobs', count: 190, is_selectable: true, order: 2 },
          { id: 'offertoday', label: 'OfferToday', count: 90, is_selectable: true, order: 3 },
          { id: 'linkedin', label: 'LinkedIn', count: 80, is_selectable: true, order: 4 },
        ],
        countries: [
          { id: 'HK', label: 'Hong Kong', count: 960, is_selectable: true, order: 0 },
          { id: 'SG', label: 'Singapore', count: 460, is_selectable: true, order: 1 },
        ],
        employer_kinds: [
          { id: 'direct', label: 'Direct Employers', count: 1120, is_selectable: true, order: 0 },
          { id: 'agency', label: 'Recruitment Agencies', count: 300, is_selectable: true, order: 1 },
        ],
      });
    }

    if (pathname === '/api/jobs/search' && method === 'POST') {
      state.recorded.jobSearchPayloads.push(body);
      const primaryLayer = body.scope?.layers?.[0] || {};
      const structured = primaryLayer.structured_filters || {};
      const q = String(primaryLayer.text_expression || body.q || '').trim().toLowerCase();
      const countryFilter = structured.country_code
        ? String(structured.country_code).toUpperCase()
        : null;
      const directOnly = Boolean(
        structured.direct_employers_only || structured.employer_kind === 'direct',
      );

      const filtered = state.jobs.filter((job) => {
        if (q && !`${job.title} ${job.company_name} ${job.description}`.toLowerCase().includes(q)) {
          return false;
        }
        if (countryFilter && job.country_code !== countryFilter) {
          return false;
        }
        if (directOnly && job.employer_kind !== 'direct') {
          return false;
        }
        return true;
      });

      return fulfillJson({
        jobs: filtered,
        total: filtered.length,
        page: 1,
        page_size: 25,
        total_pages: 1,
        result_kind: 'exhaustive',
        export_max_rows: 10000,
        facets: {
          sources: [
            { id: 'jobsdb', label: 'JobsDB', count: 12, is_selectable: true, order: 1 },
            { id: 'jobstreet_sg', label: 'JobStreet SG', count: 9, is_selectable: true, order: 2 },
            { id: 'linkedin', label: 'LinkedIn', count: 5, is_selectable: true, order: 3 },
          ],
          countries: [
            { id: 'HK', label: 'HK', count: 1, is_selectable: true, order: 1 },
            { id: 'SG', label: 'SG', count: 1, is_selectable: true, order: 2 },
          ],
          employer_kinds: [
            { id: 'direct', label: 'Direct Employers', count: 2, is_selectable: true, order: 1 },
          ],
        },
      });
    }

    if (pathname === '/api/jobs/filters') {
      return fulfillJson({
        sources: ['jobsdb', 'jobstreet_sg', 'ctgoodjobs', 'offertoday', 'linkedin'],
        employment_types: [
          { code: 'full_time', label: 'Full-time', order: 1 },
          { code: 'contract', label: 'Contract', order: 2 },
        ],
      });
    }

    if (pathname === '/api/job-intelligence/skills/tree') {
      return fulfillJson({
        nodes: [
          { code: 'python', level: 'skill', is_assignable: true, labels: { en: 'Python' } },
          { code: 'typescript', level: 'skill', is_assignable: true, labels: { en: 'TypeScript' } },
        ],
      });
    }

    if (pathname === '/api/jobs/manual' && method === 'POST') {
      state.recorded.manualJobPayloads.push({
        body,
        idempotencyKey: request.headers()['idempotency-key'] || null,
      });
      const created = {
        id: '99999999-9999-4999-8999-999999999999',
        job_id: 'manual:e2e-1',
        title: body.title || 'Manual Role',
        company_id: 'cccc3333-3333-4333-8333-333333333333',
        company_name: body.new_company?.name || 'Manual Employer',
        location: body.location || 'Hong Kong',
        country_code: 'HK',
        source_site: 'manual',
        origin: 'manual',
        employer_kind: 'direct',
        manual_editable: true,
        description: body.description || '',
        effective_salary_currency: body.salary_currency || 'HKD',
        currency_inferred: false,
        posted_date: '2026-11-29T00:00:00Z',
        created_at: '2026-11-29T00:00:00Z',
        updated_at: '2026-11-29T00:00:00Z',
      };
      state.jobs.unshift(created);
      return fulfillJson(created, 201);
    }

    if (/^\/api\/jobs\/[^/]+\/similar$/.test(pathname)) {
      return fulfillJson({ items: [], total: 0 });
    }

    const jobDetailMatch = pathname.match(/^\/api\/jobs\/([^/]+)$/);
    if (jobDetailMatch && method === 'GET') {
      const found = state.jobs.find((item) => item.id === decodeURIComponent(jobDetailMatch[1]));
      return found ? fulfillJson(found) : fulfillJson({ detail: 'Not found' }, 404);
    }

    // Companies workspace
    if (pathname === '/api/companies/industries') {
      return fulfillJson({ industries: state.industries });
    }

    if (pathname === '/api/companies/enrichment-runs/current') {
      return fulfillJson(null);
    }

    if (pathname === '/api/companies' && method === 'GET') {
      const q = (url.searchParams.get('q') || '').trim().toLowerCase();
      const filtered = state.companies.filter(
        (c) => !q || `${c.name} ${c.canonical_employer_name}`.toLowerCase().includes(q),
      );
      return fulfillJson({
        items: filtered,
        total: filtered.length,
        page: 1,
        page_size: 25,
        total_pages: 1,
      });
    }

    const companyPatchMatch = pathname.match(/^\/api\/companies\/([^/]+)\/classification$/);
    if (companyPatchMatch && method === 'PATCH') {
      const companyId = decodeURIComponent(companyPatchMatch[1]);
      state.recorded.companyClassificationPatches.push({ companyId, body });
      for (const comp of state.companies) {
        if (comp.id === companyId || comp.canonical_employer_id === 'ce-acme-cloud') {
          if (body.employer_kind) {
            comp.employer_kind = body.employer_kind;
            comp.employer_kind_override_by_operator = true;
          }
          if (body.primary_industry_code) {
            comp.primary_industry_code = body.primary_industry_code;
            comp.primary_industry_label = 'Digital Payments & Wallets';
            comp.industry_override_by_operator = true;
          }
        }
      }
      const updated = state.companies.find((c) => c.id === companyId) || state.companies[0];
      return fulfillJson(updated);
    }

    const companyDetailMatch = pathname.match(/^\/api\/companies\/([^/]+)$/);
    if (companyDetailMatch && method === 'GET') {
      const found = state.companies.find((c) => c.id === decodeURIComponent(companyDetailMatch[1]));
      return found ? fulfillJson(found) : fulfillJson({ detail: 'Not found' }, 404);
    }

    // Collection workspace
    if (pathname === '/api/task-control-board') {
      const sourceSite = url.searchParams.get('source_site') || 'jobsdb';
      return fulfillJson(state.makeBoard(sourceSite));
    }

    if (pathname.startsWith('/api/source-classifications/')) {
      const source = decodeURIComponent(pathname.replace('/api/source-classifications/', ''));
      return fulfillJson({
        source_site: source,
        classifications: [
          { id: `${source}:it`, label: 'Information Technology', native_id: 'it', active: true },
          { id: `${source}:finance`, label: 'Banking & Finance', native_id: 'finance', active: true },
        ],
      });
    }

    if (pathname === '/api/crawl-jobs/tasks') {
      const statusFilter = url.searchParams.get('status');
      if (statusFilter === 'manual_action_required') {
        return fulfillJson({
          items: state.alertsEnabled
            ? [{ crawl_job_id: 'run-manual-1', source_site: 'jobsdb', status: 'manual_action_required' }]
            : [],
          total: state.alertsEnabled ? 1 : 0,
        });
      }
      return fulfillJson({
        items: [
          {
            crawl_job_id: 'run-1',
            source_site: 'linkedin',
            crawl_phase: 'listing',
            crawl_mode: 'headless',
            status: 'completed',
            persisted_status: 'completed',
            updated_at: '2026-11-29T07:10:00Z',
            queued_at: '2026-11-29T07:00:00Z',
            dispatch_plan_id: 'dp-linkedin-001',
            dispatch_plan_fingerprint: 'fp-sha256-linkedin-001',
            prefect_flow_run_id: 'flow-run-abc-123',
            prefect_ui_url: 'http://127.0.0.1:4200/runs/flow-run/flow-run-abc-123',
            authority: {
              authority_kind: 'dispatch_plan',
              dispatch_plan_id: 'dp-linkedin-001',
              dispatch_plan_fingerprint: 'fp-sha256-linkedin-001',
              plan_state: 'consumed',
              authored_scope: { source_site: 'linkedin', mode: 'all', classification_ids: [] },
              readiness: { status: 'ready', checked_at: '2026-11-29T07:00:00Z' },
              resolved_scope: {
                source_site: 'linkedin',
                authored_scope: { source_site: 'linkedin', mode: 'all', classification_ids: [] },
                classification_expansion_hash: 'eh1',
                query_target_count: 10,
                query_targets: [],
                selected_classifications: [],
              },
            },
            listing_completed: true,
            listing_partial: false,
            listing_condition_count: 10,
            listing_natural_condition_count: 10,
            listing_capped_condition_count: 0,
          },
        ],
        total: 1,
        page: 1,
        page_size: 20,
        total_pages: 1,
      });
    }

    if (pathname === '/api/crawl-jobs/tasks/run-1') {
      return fulfillJson({
        run: {
          crawl_job_id: 'run-1',
          source_site: 'linkedin',
          crawl_phase: 'listing',
          crawl_mode: 'headless',
          status: 'completed',
          persisted_status: 'completed',
          updated_at: '2026-11-29T07:10:00Z',
          queued_at: '2026-11-29T07:00:00Z',
          dispatch_plan_id: 'dp-linkedin-001',
          dispatch_plan_fingerprint: 'fp-sha256-linkedin-001',
          prefect_flow_run_id: 'flow-run-abc-123',
          prefect_ui_url: 'http://127.0.0.1:4200/runs/flow-run/flow-run-abc-123',
          authority: {
            authority_kind: 'dispatch_plan',
            dispatch_plan_id: 'dp-linkedin-001',
            dispatch_plan_fingerprint: 'fp-sha256-linkedin-001',
            plan_state: 'consumed',
            authored_scope: { source_site: 'linkedin', mode: 'all', classification_ids: [] },
            readiness: { status: 'ready', checked_at: '2026-11-29T07:00:00Z' },
            resolved_scope: {
              source_site: 'linkedin',
              authored_scope: { source_site: 'linkedin', mode: 'all', classification_ids: [] },
              classification_expansion_hash: 'eh1',
              query_target_count: 10,
              query_targets: [],
              selected_classifications: [],
            },
          },
        },
        actions: [],
      });
    }

    if (/^\/api\/crawl-jobs\/[^/]+\/events$/.test(pathname)) {
      return fulfillJson({ items: [], total: 0 });
    }

    if (pathname === '/api/offertoday-keyword-packs' && method === 'GET') {
      const enabledCount = state.offerTodayKeywords.filter((item) => item.enabled).length;
      return fulfillJson({
        items: state.offerTodayKeywords,
        enabled_counts: { 'offertoday:it': enabledCount },
      });
    }

    if (pathname === '/api/offertoday-keyword-packs/entries' && method === 'POST') {
      state.recorded.keywordPosts.push(body);
      const entry = {
        id: `ot-kw-${state.offerTodayKeywords.length + 1}`,
        classification_id: body.classification_id || 'offertoday:it',
        classification_label: 'Information Technology',
        keyword: body.keyword,
        normalized_keyword: String(body.keyword || '').toLowerCase(),
        enabled: body.enabled ?? true,
        notes: body.notes ?? '',
        last_new_job_ids: 0,
        last_duplicate_rate: null,
        last_run_at: null,
        updated_at: '2026-11-29T08:00:00Z',
      };
      state.offerTodayKeywords.push(entry);
      return fulfillJson({ entry, mutation_id: 'mut-add-1' }, 201);
    }

    const otPatchMatch = pathname.match(/^\/api\/offertoday-keyword-packs\/entries\/([^/]+)$/);
    if (otPatchMatch && method === 'PATCH') {
      const entryId = decodeURIComponent(otPatchMatch[1]);
      state.recorded.keywordPatches.push({ entryId, body });
      const target = state.offerTodayKeywords.find((k) => k.id === entryId);
      if (target) {
        if (typeof body.enabled === 'boolean') target.enabled = body.enabled;
        if (typeof body.keyword === 'string') target.keyword = body.keyword;
        if (typeof body.notes === 'string') target.notes = body.notes;
      }
      return fulfillJson({ entry: target, mutation_id: 'mut-patch-1' });
    }

    if (pathname === '/api/linkedin-keyword-packs' && method === 'GET') {
      const enabledCount = state.linkedInKeywords.filter((item) => item.enabled).length;
      return fulfillJson({
        items: state.linkedInKeywords,
        enabled_counts: { 'linkedin:it': enabledCount },
      });
    }

    if (pathname === '/api/settings/scraper-pacing' && method === 'GET') {
      return fulfillJson({ active_detail_task_count: 0, items: state.pacingItems });
    }

    if (pathname === '/api/settings/scraper-pacing/polite-preset' && method === 'POST') {
      state.recorded.politePresetPosts.push({ scope: 'all' });
      state.pacingItems.forEach((item) => {
        const preset = politePresetsBySource[item.source_site];
        if (preset) Object.assign(item, preset);
      });
      return fulfillJson({ active_detail_task_count: 0, items: state.pacingItems });
    }

    const politeSourceMatch = pathname.match(/^\/api\/settings\/scraper-pacing\/([^/]+)\/polite-preset$/);
    if (politeSourceMatch && method === 'POST') {
      const sourceSite = decodeURIComponent(politeSourceMatch[1]);
      state.recorded.politePresetPosts.push({ scope: sourceSite });
      const target = state.pacingItems.find((item) => item.source_site === sourceSite);
      const preset = politePresetsBySource[sourceSite];
      if (target && preset) Object.assign(target, preset);
      return fulfillJson(target ?? { source_site: sourceSite, ...(preset || {}) });
    }

    if (pathname === '/api/settings/proxy-policy' && method === 'GET') {
      return fulfillJson(state.proxyPolicy);
    }

    // AI & Leads workspace
    if (pathname === '/api/ai/overview') {
      return fulfillJson({
        total_jobs: 1420,
        enriched_jobs: 1180,
        pending_jobs: 150,
        running_runs: 0,
        active_runs: 0,
        failed_jobs: state.alertsEnabled ? 3 : 0,
        failed_items: state.alertsEnabled ? 3 : 0,
      });
    }

    if (pathname === '/api/ai/pending/filter-options') {
      return fulfillJson({
        sources: [
          {
            source_site: 'jobsdb',
            classifications: [
              { id: 'cls-it', source_site: 'jobsdb', name: 'Information Technology', subclassification_options: [] },
            ],
          },
        ],
      });
    }

    if (pathname === '/api/ai/pending/preview' && method === 'POST') {
      return fulfillJson({
        matching_pending_count: 150,
        selected_item_count: 50,
        effective_item_count: 50,
        excluded_item_count: 0,
        excluded_items: [],
      });
    }

    if (pathname === '/api/ai/runs' && method === 'GET') {
      return fulfillJson({ runs: state.aiRuns });
    }

    if (pathname === '/api/ai/runs' && method === 'POST') {
      state.recorded.aiRunPosts.push(body);
      const newRun = {
        id: 'run-new-batch-e2e',
        status: 'completed',
        total_items: body.limit ?? 50,
        pending_items: 0,
        completed_items: body.limit ?? 50,
        failed_items: 0,
        excluded_items: 0,
        execution_mode: body.execution_mode ?? 'batch',
        provider_batch_id: 'msgbatch_e2e_999',
        prefect_flow_run_id: 'pf-flow-e2e',
        prefect_ui_url: 'http://127.0.0.1:4200/runs/flow-run/pf-flow-e2e',
      };
      state.aiRuns.unshift(newRun);
      return fulfillJson(newRun, 201);
    }

    if (/^\/api\/ai\/runs\/[^/]+\/items$/.test(pathname)) {
      return fulfillJson({ items: [], total: 0, page: 1, page_size: 20 });
    }

    if (pathname === '/api/leads' && method === 'GET') {
      const requestedStatus = url.searchParams.get('status') || 'pending_review';
      const activeLeads = state.alertsEnabled ? state.leads : [];
      const pendingItems = activeLeads.filter((l) => l.status === 'pending_review');
      const promotedItems = activeLeads.filter((l) => l.status === 'promoted');
      const dismissedItems = activeLeads.filter((l) => l.status === 'dismissed');
      const activeItems = activeLeads.filter((l) => l.status === requestedStatus);
      return fulfillJson({
        items: activeItems,
        total: activeItems.length,
        page: 1,
        page_size: 20,
        counts_by_status: {
          pending_review: pendingItems.length,
          promoted: promotedItems.length,
          dismissed: dismissedItems.length,
        },
        auto_promote_high_confidence_leads: state.getAutoPromote(),
      });
    }

    const promoteMatch = pathname.match(/^\/api\/leads\/([^/]+)\/promote$/);
    if (promoteMatch && method === 'POST') {
      const leadId = decodeURIComponent(promoteMatch[1]);
      state.recorded.leadPromotes.push({ leadId, body });
      const target = state.leads.find((l) => l.id === leadId);
      if (target) {
        target.status = 'promoted';
        target.promoted_job_id = 'job-promoted-1';
      }
      return fulfillJson({ lead: target, promoted_job_id: 'job-promoted-1' });
    }

    const dismissMatch = pathname.match(/^\/api\/leads\/([^/]+)\/dismiss$/);
    if (dismissMatch && method === 'POST') {
      const leadId = decodeURIComponent(dismissMatch[1]);
      state.recorded.leadDismisses.push({ leadId, body });
      const target = state.leads.find((l) => l.id === leadId);
      if (target) {
        target.status = 'dismissed';
      }
      return fulfillJson({ lead: target });
    }

    // Settings workspace
    if (pathname === '/api/settings/ai' && method === 'GET') {
      return fulfillJson(state.makeAiSettings());
    }

    if (pathname === '/api/settings/ai' && method === 'PUT') {
      state.recorded.aiSettingsPuts.push(body);
      if (typeof body.auto_promote_high_confidence_leads === 'boolean') {
        state.setAutoPromote(body.auto_promote_high_confidence_leads);
      }
      return fulfillJson(state.makeAiSettings());
    }

    return fulfillJson({});
  });

  return state;
}

test.describe('Job Intelligence 5-Workspace E2E Workflows', () => {
  test('a) Dual-zone 5-workspace navigation and all legacy hash redirects', async ({ page }) => {
    await installMockApi(page);
    await page.goto('/#dashboard');

    // Legacy #dashboard redirects to #/overview with modern branding
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
    await expect(page).toHaveURL(/#\/overview$/);
    await expect(page.getByText('Job Intelligence')).toBeVisible();
    await expect(page.getByText('HK & SG Workstation')).toBeVisible();
    await expect(page.getByText(/JobsDB Ops/i)).toHaveCount(0);
    await expect(page.getByText(/Operational overview: Current/i)).toHaveCount(0);
    await expect(page.getByText(/Diagnostic ID/i)).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Actionable Alerts' })).toHaveCount(0);

    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await expect(nav.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page');

    // Navigate across all 5 workspaces + Settings footer
    await nav.getByRole('link', { name: 'Jobs' }).click();
    await expect(page).toHaveURL(/#\/jobs/);
    await expect(page.getByText('Staff Python Platform Engineer').first()).toBeVisible();

    await nav.getByRole('link', { name: 'Companies' }).click();
    await expect(page).toHaveURL(/#\/companies/);
    await expect(page.getByRole('heading', { level: 1, name: 'Companies' })).toBeVisible();

    await nav.getByRole('link', { name: 'Collection' }).click();
    await expect(page).toHaveURL(/#\/collection/);
    await expect(page.getByRole('heading', { level: 1, name: 'Collection' })).toBeVisible();

    await nav.getByRole('link', { name: 'AI & Leads' }).click();
    await expect(page).toHaveURL(/#\/ai-leads/);
    await expect(page.getByRole('heading', { level: 1, name: 'AI & Leads' })).toBeVisible();

    await nav.getByRole('link', { name: 'Settings' }).click();
    await expect(page).toHaveURL(/#\/settings/);
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

    // Verify all legacy hash redirects
    await page.goto('/#crawl-tasks');
    await expect(page).toHaveURL(/#\/collection\?tab=runs/);
    await expect(page.getByRole('tab', { name: 'Crawl Runs' })).toHaveAttribute('aria-selected', 'true');

    await page.goto('/#offertoday-keywords');
    await expect(page).toHaveURL(/#\/collection\?tab=keywords/);
    await expect(page.getByRole('tab', { name: 'Keywords' })).toHaveAttribute('aria-selected', 'true');

    await page.goto('/#settings?section=scraper-pacing');
    await expect(page).toHaveURL(/#\/collection\?tab=pacing/);
    await expect(page.getByRole('tab', { name: /Pacing & Proxy/i })).toHaveAttribute('aria-selected', 'true');

    await page.goto('/#ai?run=run-active-batch');
    await expect(page).toHaveURL(/#\/ai-leads\?tab=jobs&run=run-active-batch/);
    await expect(page.getByRole('tab', { name: 'Job AI Enrichment' })).toHaveAttribute('aria-selected', 'true');

    await page.goto('/#add-job');
    await expect(page).toHaveURL(/#\/jobs\?intake=1/);
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Add Job' })).toBeVisible();
  });

  test('b) Jobs Explorer: Meilisearch search, HK/SG & Direct Employers filters, Master-Detail J/K stepping, and + Add Job drawer', async ({
    page,
  }) => {
    const state = await installMockApi(page);
    await page.goto('/#/jobs');

    // Initial Master-Detail split preview displays Job 1
    const detailPane = page.getByLabel('Job detail preview');
    await expect(detailPane.getByRole('heading', { name: 'Staff Python Platform Engineer' })).toBeVisible();

    // J / K keyboard stepping moves selection to Job 2 (with Hiring Contact Evidence) and back
    await page.keyboard.press('j');
    await expect(detailPane.getByRole('heading', { name: 'Founding AI Engineer (Hiring Direct)' })).toBeVisible();
    await expect(detailPane.getByLabel('Hiring Contact Evidence')).toBeVisible();
    await expect(detailPane.getByText('Alex Chan')).toBeVisible();

    await page.keyboard.press('k');
    await expect(detailPane.getByRole('heading', { name: 'Staff Python Platform Engineer' })).toBeVisible();

    // Country SG filter + Direct Employers Only switch + Meilisearch query
    const countryGroup = page.getByRole('group', { name: 'Country' });
    await countryGroup.getByRole('button', { name: /^SG\b/ }).click();
    await expect(detailPane.getByRole('heading', { name: 'Founding AI Engineer (Hiring Direct)' })).toBeVisible();

    await page.getByRole('switch', { name: 'Direct Employers Only' }).click();
    await expect
      .poll(() =>
        state.recorded.jobSearchPayloads.some((payload) => {
          const sf = payload.scope?.layers?.[0]?.structured_filters || {};
          return sf.country_code === 'SG' && sf.employer_kind === 'direct';
        }),
      )
      .toBe(true);

    // Search via sticky search input
    await countryGroup.getByRole('button', { name: /^All\b/ }).click();
    const searchInput = page.getByRole('textbox', { name: 'Search jobs' });
    await searchInput.fill('Python');
    await searchInput.press('Enter');
    await expect
      .poll(() =>
        state.recorded.jobSearchPayloads.some(
          (payload) => payload.scope?.layers?.[0]?.text_expression === 'Python',
        ),
      )
      .toBe(true);

    // + Add Job slide-over drawer submits manual job with Idempotency-Key
    await page.getByRole('button', { name: /Add Job/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/Job Title/i).fill('Principal Rust Engineer');
    await dialog.getByLabel(/Company Name/i).fill('Harbour Systems');
    await dialog.getByLabel(/^Description/i).fill('Build high-throughput low-latency trading engines.');
    await dialog.getByRole('button', { name: /Save Job/i }).click();

    await expect.poll(() => state.recorded.manualJobPayloads.length).toBe(1);
    expect(state.recorded.manualJobPayloads[0].idempotencyKey).toBeTruthy();
    expect(state.recorded.manualJobPayloads[0].body.title).toBe('Principal Rust Engineer');
  });

  test('c) Companies Directory: Canonical Employer list and inline 2-level industry + employer_kind override', async ({
    page,
  }) => {
    const state = await installMockApi(page);
    await page.goto('/#/companies');

    await expect(page.getByRole('heading', { level: 1, name: 'Companies' })).toBeVisible();
    const acmeButton = page.getByRole('button', { name: 'Acme Cloud' });
    await expect(acmeButton).toBeVisible();
    const acmeCard = acmeButton.locator('xpath=ancestor::article');
    await expect(acmeCard.getByText('Direct Employer')).toBeVisible();

    // Open Classification / Detail Sheet
    await acmeCard.getByRole('button', { name: /Edit Classification/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Acme Cloud HK')).toBeVisible();
    await expect(dialog.getByText('Acme Cloud SG')).toBeVisible();

    // Technical Details collapsed by default
    await expect(dialog.getByText('ce-acme-cloud')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Technical Details' }).click();
    await expect(dialog.getByText('ce-acme-cloud')).toBeVisible();

    // Apply 2-level industry + employer_kind override
    await dialog.getByLabel('Employer Kind').selectOption('agency');
    await dialog.getByLabel('Industry Sector').selectOption('fintech_financial_services');
    await dialog.getByLabel('Sub-Industry').selectOption('fintech_payments');
    await dialog.getByRole('button', { name: /Save Classification/i }).click();

    await expect.poll(() => state.recorded.companyClassificationPatches.length).toBe(1);
    expect(state.recorded.companyClassificationPatches[0].body).toEqual({
      employer_kind: 'agency',
      primary_industry_code: 'fintech_payments',
    });
    await expect(dialog.getByText('Classification saved')).toBeVisible();

    // Close sheet and confirm card reflects updated classification
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(acmeCard.getByText('Recruitment Agency')).toBeVisible();
    await expect(acmeCard.getByText('FinTech & Financial Services › Digital Payments & Wallets')).toBeVisible();
  });

  test('d) Collection Control Plane: Automations, Crawl Runs with Prefect UI & Technical Details, inline Keywords toggle/add, and Pacing & Proxy', async ({
    page,
  }) => {
    const state = await installMockApi(page);
    await page.goto('/#/collection');

    // Tab 1: Automations
    await expect(page.getByRole('heading', { level: 1, name: 'Collection' })).toBeVisible();
    await expect(page.getByText('Morning jobsdb sweep')).toBeVisible();

    // Tab 2: Crawl Runs (Prefect UI link + collapsible Technical Details)
    await page.getByRole('tab', { name: 'Crawl Runs' }).click();
    await expect(page.getByRole('link', { name: /Open in Prefect UI/i })).toHaveAttribute(
      'href',
      'http://127.0.0.1:4200/runs/flow-run/flow-run-abc-123',
    );
    await expect(page.getByText('dp-linkedin-001')).toHaveCount(0);
    await page.getByRole('button', { name: 'Technical Details' }).first().click();
    await expect(page.getByText('dp-linkedin-001')).toBeVisible();

    // Tab 3: Keywords (inline switch toggle + inline Add Keyword)
    await page.getByRole('tab', { name: 'Keywords' }).click();
    await expect(page.getByText('cloud engineer')).toBeVisible();
    await page.getByRole('switch', { name: /Toggle cloud engineer/i }).click();
    await expect.poll(() => state.recorded.keywordPatches.length).toBe(1);
    expect(state.recorded.keywordPatches[0].body).toEqual({ enabled: false });

    await page.getByRole('button', { name: /Add Keyword/i }).click();
    await page.getByLabel(/New keyword text/i).fill('site reliability engineer');
    await page.getByLabel(/New keyword notes/i).fill('HK SRE coverage');
    await page.getByRole('button', { name: /Save Keyword/i }).click();
    await expect.poll(() => state.recorded.keywordPosts.length).toBe(1);
    await expect(page.getByText('site reliability engineer', { exact: true })).toBeVisible();

    // Tab 4: Pacing & Proxy
    await page.getByRole('tab', { name: /Pacing & Proxy/i }).click();
    await expect(page.getByText(/Residential Gateway/i)).toBeVisible();
    await expect(page.getByText(/Sticky Session/i).first()).toBeVisible();
    await page.getByRole('button', { name: /Apply Polite Preset \(All Sources\)/i }).click();
    await expect.poll(() => state.recorded.politePresetPosts.length).toBe(1);
    await expect(page.getByText('Polite anti-rate-limit preset applied.')).toBeVisible();
    await expect(page.getByLabel('JobsDB Min Interval')).toHaveValue('4');
    await expect(page.getByLabel('LinkedIn Jobs Min Interval')).toHaveValue('5');
  });

  test('e) AI & Leads (Batch API without lockout + Lead Inbox triage), Overview exception-first KPIs, and Settings', async ({
    page,
  }) => {
    const state = await installMockApi(page, { alertsEnabled: true });

    // 1. Overview KPIs + Exception-First alert strip
    await page.goto('/#/overview');
    await expect(page.getByText('Active Jobs')).toBeVisible();
    await expect(page.getByText('1,420')).toBeVisible();
    await expect(page.getByText('88%')).toBeVisible();
    const alertRegion = page.getByRole('region', { name: 'Actionable Alerts' });
    await expect(alertRegion).toBeVisible();
    await expect(alertRegion.getByText(/3 failed AI enrichment jobs/i)).toBeVisible();
    await expect(alertRegion.getByText(/2 hiring leads pending review/i)).toBeVisible();

    // 2. AI & Leads: Launch Batch API run with ZERO lockout wall
    await page.getByRole('link', { name: 'AI & Leads' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'AI & Leads' })).toBeVisible();
    await expect(page.getByText(/I have reviewed current runs/i)).toHaveCount(0);

    await page.getByRole('button', { name: /Batch API \(50% Cost\)/i }).click();
    await page.getByRole('button', { name: /Launch Run/i }).click();
    await expect.poll(() => state.recorded.aiRunPosts.length).toBe(1);
    expect(state.recorded.aiRunPosts[0].execution_mode).toBe('batch');

    // Switch to LinkedIn Lead Inbox: Promote lead-1 and Dismiss lead-2
    await page.getByRole('tab', { name: /LinkedIn Lead Inbox/i }).click();
    await expect(page.getByText('Senior Backend Engineer')).toBeVisible();
    await expect(page.getByText('Cloud Architect')).toBeVisible();

    const firstLeadCard = page.getByText('Senior Backend Engineer').locator('xpath=ancestor::article');
    await firstLeadCard.getByRole('button', { name: 'Promote', exact: true }).click();
    await expect.poll(() => state.recorded.leadPromotes.length).toBe(1);
    expect(state.recorded.leadPromotes[0].leadId).toBe('lead-1');

    const secondLeadCard = page.getByText('Cloud Architect').locator('xpath=ancestor::article');
    await secondLeadCard.getByRole('button', { name: 'Dismiss', exact: true }).click();
    await expect.poll(() => state.recorded.leadDismisses.length).toBe(1);
    expect(state.recorded.leadDismisses[0].leadId).toBe('lead-2');

    // 3. Settings: LLM Providers, Proxy Policy, Search & Orchestration, Lead Inbox Auto-Promote toggle
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'LLM Providers' })).toHaveAttribute('aria-selected', 'true');

    await page.getByRole('tab', { name: 'Proxy Policy' }).click();
    await expect(page.getByText(/Direct \/ Static Only/i)).toBeVisible();

    await page.getByRole('tab', { name: /Search & Orchestration/i }).click();
    await expect(page.getByText(/Prefect 3/i).first()).toBeVisible();

    await page.getByRole('tab', { name: 'Lead Inbox Policy' }).click();
    const autoPromoteSwitch = page.getByRole('switch', { name: 'Auto-Promote High-Confidence Leads' });
    await expect(autoPromoteSwitch).toHaveAttribute('aria-checked', 'false');
    await autoPromoteSwitch.click();
    await expect.poll(() => state.recorded.aiSettingsPuts.length).toBe(1);
    expect(state.recorded.aiSettingsPuts[0]).toEqual({
      auto_promote_high_confidence_leads: true,
    });
    await expect(autoPromoteSwitch).toHaveAttribute('aria-checked', 'true');
  });
});
