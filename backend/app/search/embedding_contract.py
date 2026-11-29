"""Shared producer/consumer contract for Meilisearch bilingual search & vectors."""

EMBEDDING_DIMENSIONS = 384
GEMINI_EMBEDDING_DIMENSIONS = 768
EMBEDDING_DOCUMENT_CONTRACT = "meilisearch-bilingual-job-v2"
EMBEDDING_MODEL_NAME = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
GEMINI_EMBEDDING_MODEL = "gemini-embedding-001"
MEILISEARCH_EMBEDDER_NAME = "default"

RANKED_RESULT_LIMIT = 1000
HYBRID_CANDIDATE_LIMIT = 2000
