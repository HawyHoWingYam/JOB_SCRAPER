# Five-Workspace Operator Experience and Quiet Health UX

## Purpose

Replace the cluttered 9-page disclaimer-heavy console with 5 cohesive Research and System Operations workspaces supporting instant Master-Detail job exploration across HK/SG sources, 2-level Company Industry and Direct-Employers-Only filtering, Hiring Contact Evidence, Canonical Employer overrides, mutation-logged inline keyword editing, and Quiet Health ergonomics.

## ADDED Requirements

### Requirement: Dual-Zone 5-Workspace Navigation Architecture
The application shell MUST organize navigation into **Research** (`Overview`, `Jobs`, `Companies`) and **System Ops** (`Collection`, `AI & Leads`) plus footer `Settings`, rebranding away from `JobsDB Ops` and consolidating legacy routes into those 5 workspaces with backward-compatible hash redirects.

#### Scenario: Navigating daily research versus pipeline operations
- **WHEN** the operator opens the application
- **THEN** the sidebar displays exactly the 5 primary workspaces plus `Settings`, while legacy hash URLs (`#scheduler`, `#crawl-tasks`, `#offertoday-keywords`, `#add-job`, `#ai`) redirect transparently to their corresponding workspace tab or drawer

### Requirement: Two-Column Master-Detail `Jobs` Explorer with Instant Facets
`Jobs` MUST provide a collapsible left Facet Rail (`Country HK/SG`, `Source`, 2-level `Company Industry`, `Direct Employers Only` toggle, `Skill`, `Company`, `Category`, `Effective Currency` + `Normalized Monthly Salary`, `Experience`, `Date`, and 1-click `Saved/Recent Searches`) with instant debounced Meilisearch filtering and a virtualized Master-Detail split view.

#### Scenario: Filtering direct-employer Singapore SGD jobs by Company Industry
- **WHEN** an operator selects `Country = SG`, `Effective Currency = SGD`, a 2-level `Company Industry`, and toggles `Direct Employers Only` in the left Facet Rail
- **THEN** results update automatically via debounced query without requiring a separate top-of-page `New search` click, excluding agency postings and comparing annual/monthly roles on one monthly scale

### Requirement: Keyboard Stepping, Duplicate Folding, Hiring Contact Evidence, and Slide-Over Intake
Within `Jobs`, the Master-Detail view MUST support `J`/`K` keyboard stepping, clickable Company and Skill chips, folded cross-source duplicate badges, unobtrusive inferred-currency indicators, structured `Hiring Contact Evidence` cards on `social_post` jobs, 1-click **Enrich This Job**, and a `+ Add Job` slide-over drawer.

#### Scenario: Triaging promoted social posts and cross-source duplicates with keyboard shortcuts
- **WHEN** an operator steps through jobs with `J`/`K` and opens a promoted `social_post` job or a folded cross-source vacancy
- **THEN** the preview pane displays `Hiring Contact Evidence` (`author_name`, `author_headline`, `author_profile_url`, `application_cta`), shows linked alternate sources without duplicating cards, and triggers single-job enrichment or navigates to the employer in one click

### Requirement: Non-Blocking Canonical Employer Directory with Operator Industry Overrides
`Companies` MUST display global `Canonical Employers` grouping cross-source and HK/SG records, MUST remain interactive during active AI runs, MUST show job counts with 1-click links to `Jobs`, and MUST allow immediate operator overrides for 2-level `Company Industry` and `employer_kind` (`direct` | `agency`).

#### Scenario: Searching employers during an active AI run and overriding industry classification
- **WHEN** a Company AI run is active and an operator searches `Companies` and updates an employer's 2-level `Company Industry` or switches `employer_kind` to `agency`
- **THEN** search remains unlocked and responsive, and the operator override saves immediately and syncs to Meilisearch without a review queue

### Requirement: Unified `Collection` Control Plane with Mutation-Logged Inline Keyword Edits
`Collection` MUST unify `Scheduler`, `Crawl Tasks`, Prefect run links, `Scraper Pacing`, Proxy health, and inline switch/add/edit controls for OfferToday and LinkedIn keyword packs (alongside bulk CSV), recording every inline or CSV change to the mutation log while keeping frozen `CrawlDispatchPlan` snapshots immutable (`ADR-0011`).

#### Scenario: Toggling a keyword inline without mutating an in-flight Dispatch Plan
- **WHEN** an operator toggles or adds a keyword inline in `Collection -> Keywords & Pacing`
- **THEN** the change persists immediately via API with a mutation-log entry without CSV download/upload, while already-dispatched `CrawlDispatchPlan` snapshots remain untouched

### Requirement: Unified `AI & Leads` Console and Exception-First `Overview`
`AI & Leads` MUST unify Job and `Canonical Employer` AI controls (interactive vs 50%-cheaper Batch API mode) with the LinkedIn Hiring Posts Lead Inbox (1-click Review, Match Employer, Promote, Dismiss plus opt-in `>= 0.90` direct-employer auto-promote toggle), while `Overview` MUST show exception-first health and real `recharts` visuals.

#### Scenario: Promoting a LinkedIn hiring lead from `AI & Leads`
- **WHEN** an operator opens `AI & Leads -> Hiring Leads` and clicks `Promote to Jobs` on a reviewed lead
- **THEN** the lead converts cleanly into a searchable `social_post` job preserving `Hiring Contact Evidence` and updates the inbox count immediately

### Requirement: Quiet Health and Progressive Disclosure Ergonomics
Workspaces MUST use plain labels (`Source Categories`, `Skill Match Rate`, `Export CSV`), MUST omit healthy read-telemetry banners (`Operational overview: Current`), MUST replace manual `"I have reviewed current runs"` lockouts with automatic idempotent reconciliation, and MUST tuck `Diagnostic ID`s and plan fingerprints inside collapsible *Technical Details*.

#### Scenario: Normal operation versus transient request failure
- **WHEN** all workspace reads succeed normally
- **THEN** pages render content immediately with zero status banners, zero population disclaimer paragraphs, and zero visible request IDs
- **AND** when an actual failure occurs, an inline alert shows a plain-language reason, a 1-click Retry button, and an expandable *Technical Details* section containing the `Diagnostic ID`
