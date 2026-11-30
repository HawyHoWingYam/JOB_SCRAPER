# Meilisearch Bilingual Hybrid Search

## Purpose

Deliver fast, accurate Traditional Chinese, Simplified Chinese, English, and technical-symbol job search plus vector-based Related Jobs via Meilisearch while eliminating English-only MiniLM embeddings, PyTorch bloat, PostgreSQL `job_embeddings` duplication, Python-loop cosine reranking, and 35-layer SQL text normalization.

## ADDED Requirements

### Requirement: Meilisearch Single-Container Bilingual Index Across Title, Company, and Description
The search layer MUST use `meilisearch/meilisearch` (bound to `127.0.0.1:7700`) as the primary search index for published jobs, indexing `title`, `company_name`, `description`, `governed_skills`, `location`, `country_code`, `source_site`, `source_classification_ids`, `employment_types`, salary fields, and `posted_date` with native CJK tokenization.

#### Scenario: Searching by Chinese keywords, job title, or company name
- **WHEN** a user searches for a Traditional Chinese term (such as `前端開發` or `數據分析`), a job title phrase, or a company name via `POST /api/jobs/search`
- **THEN** Meilisearch matches records across `title`, `company_name`, and `description` without stripping CJK characters or invoking 35 nested SQL `REPLACE()` functions
- **AND** returns accurate facet counts for source, skill, company, employment type, and classification in a single query

### Requirement: Technical Symbol Preservation, Short-Token Typo Guard, and Exact Phrases
Meilisearch index settings MUST configure `nonSeparatorTokens` including `+`, `#`, and `.` so technical terms (`C++`, `C#`, `.NET`, `Node.js`) match accurately, MUST disable typo tolerance for tokens of 3 characters or fewer (`Go`, `AI`, `QA`) via `minWordSizeForTypos`, and MUST preserve `"..."` quoted exact-phrase matching.

#### Scenario: Searching technical symbols, short acronyms, and exact phrases
- **WHEN** a user searches for `C++`, `C#`, `.NET`, `Go`, or `"Staff Backend Engineer"`
- **THEN** Meilisearch matches exact `C++`/`C#`/`.NET` tokens without stripping symbols, does not fuzzy-match `Go` against unrelated words like `to` or `no`, and enforces exact phrase order inside quotes

### Requirement: Multilingual Hybrid Retrieval and Vector Related Jobs Without PyTorch
Hybrid semantic search and `Related Jobs` similarity (`GET /api/jobs/{job_id}/similar`, `GET /api/recommendations/jobs`) MUST run through Meilisearch vector retrieval using a cloud multilingual embedding API (`gemini-embedding-001`) or local `sentence-transformers` (`backend="onnx"`), retiring PyTorch, `hybrid_ranker.py`, and PostgreSQL `job_embeddings`.

#### Scenario: Running cross-lingual hybrid search and Related Jobs similarity
- **WHEN** a user runs `POST /api/jobs/search` with `retrieval_mode="hybrid"` across English/Chinese postings or requests `GET /api/jobs/{job_id}/similar`
- **THEN** Meilisearch executes hybrid ranking and vector similarity internally without hydrating 2,000 ORM objects into Python memory or querying PostgreSQL `job_embeddings`
- **AND** `Dockerfile.ml`, CPU `torch`, and dual vector storage are retired

### Requirement: Idempotent PostgreSQL-to-Meilisearch Synchronization and Full Reindex
Every job create, update, manual edit, AI skill enrichment commit, and soft-delete in PostgreSQL MUST synchronize the affected job document(s) to Meilisearch idempotently, and an idempotent CLI command (`python -m scripts.reindex_meilisearch`) MUST rebuild the entire index from PostgreSQL on demand.

#### Scenario: Recovering or rebuilding Meilisearch from PostgreSQL
- **WHEN** Meilisearch storage is cleared or upgraded and the operator runs `python -m scripts.reindex_meilisearch`
- **THEN** all non-deleted jobs in PostgreSQL are batched and indexed into Meilisearch with matching total counts and filterable facets
- **AND** lexical, semantic, hybrid, related-job, and CSV export endpoints return consistent results against PostgreSQL IDs
