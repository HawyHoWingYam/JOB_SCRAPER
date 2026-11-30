# LiteLLM and PydanticAI Gateway with Batch Enrichment

## Purpose

Consolidate multi-provider LLM routing, typed Pydantic v2 structured extraction, Canonical Employer industry and agency classification, validation retries, and 50%-cheaper asynchronous Batch API enrichment using LiteLLM and PydanticAI while deleting over 2,500 lines of custom SDK and JSON-parsing boilerplate.

## ADDED Requirements

### Requirement: Unified Multi-Provider Routing and Typed PydanticAI Extraction
All LLM job insight, skill mapping, Canonical Employer enrichment, and hiring-post extraction flows MUST execute through `pydantic/pydantic-ai` typed agents backed by `BerriAI/litellm` provider routing (`anthropic`, `gemini`, `deepseek`, `zhipu` via OpenAI-compatible endpoint, custom relays), validating outputs against Pydantic v2 schemas with automatic retry feedback.

#### Scenario: Extracting structured job insights across interchangeable providers
- **WHEN** an operator switches the active runtime provider in Settings from Gemini to Anthropic or DeepSeek/Zhipu and runs job enrichment
- **THEN** `PydanticAI` + `LiteLLM` invokes the configured provider using Fernet-decrypted credentials, validates the response against `JobInsightOutput`, automatically retries malformed outputs up to bounded retries, and records token usage and latency

### Requirement: Canonical Employer Industry and Direct-vs-Agency Classification
`CompanyEnrichmentService` MUST run once per global `Canonical Employer` across all grouped Source `Company` records, generating `ai_description`, classifying `employer_kind` (`direct` | `agency`), and mapping `Source Industry Labels` plus employer evidence into the two-level `Company Industry Taxonomy` immediately while preserving operator overrides.

#### Scenario: Enriching a multinational employer across Sources without overriding operator edits
- **WHEN** `CompanyEnrichmentService` enriches a `Canonical Employer` linked to both `jobsdb` and `jobstreet_sg` Company rows
- **THEN** a single `PydanticAI` call populates shared `ai_description`, `employer_kind`, and a governed 2-level `Company Industry` usable immediately in Meilisearch without a blocking review queue
- **AND** if an operator has explicitly overridden `primary_industry_code` or `employer_kind`, enrichment preserves those operator decisions untouched

### Requirement: Provider Batch API Execution and Prompt Caching for Bulk Enrichment
Post-crawl and large batch AI enrichment runs MUST support an asynchronous `batch` execution mode targeting Gemini Batch API and Anthropic Message Batches (with system prompt caching for governed skill/classification taxonomy context) while preserving interactive low-latency single-job and employer enrichment calls.

#### Scenario: Submitting and settling a post-crawl batch enrichment run
- **WHEN** a bulk enrichment run is triggered in `batch` mode for 500 unenriched jobs
- **THEN** the orchestrator serializes schema-bound JSONL batch requests to the provider's Batch API, persists the provider `batch_id`, polls settlement asynchronously via Prefect without blocking interactive API requests, and commits validated results with full per-item error tracking
- **AND** single-job enrichment requests continue executing synchronously/interactively with immediate feedback
