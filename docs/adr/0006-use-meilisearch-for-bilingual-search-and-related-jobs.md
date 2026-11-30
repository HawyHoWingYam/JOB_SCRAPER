# Use Meilisearch for bilingual search and related jobs

Status: accepted

Meilisearch owns both bilingual (Traditional/Simplified Chinese and English) lexical/hybrid job search across Title, Company, Skills, and Description and vector similarity queries for Related Jobs, retiring PostgreSQL `job_embeddings` and Python-loop cosine reranking. Keeping a single search and similarity projection avoids dual-writing vectors across PostgreSQL and Meilisearch, eliminates the 3.4 GB PyTorch container and English-only MiniLM model, and preserves exact technical tokens (`+`, `#`, `.`), quoted phrase matching, and disabled typo tolerance for short terms (`<=3` characters).

## Considered Options

- Dual-write multilingual vectors to both PostgreSQL `job_embeddings` and Meilisearch `userProvided` embedders: rejected for the default architecture because it duplicates vector storage, sync paths, and ranking drift across two engines.
- Stay on PostgreSQL `pgvector` + 35 nested SQL `REPLACE()` predicates: rejected due to broken CJK tokenization, slow ORM hydration in `hybrid_ranker.py`, and missing sub-20ms facet counts.
