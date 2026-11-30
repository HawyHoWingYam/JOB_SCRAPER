# Keep Dispatch Plans authoritative over Prefect execution

Status: accepted

PostgreSQL domain tables (`ScrapeSchedule`, `CrawlDispatchPlan`, `CrawlJob`) remain the sole product authority for authored crawl scopes, frozen classification/keyword targets, and run provenance, while Prefect operates strictly as the durable execution, concurrency, retry, and pause/resume runtime triggered one-way by FastAPI. This retires Redis Streams, `EventOutbox`, `APScheduler`, `StartupRecoveryService`, and `psutil` subprocess babysitting without creating split-brain schedulers between Prefect Deployments and application domain tables.

## Considered Options

- Replace `ScrapeSchedule` and `CrawlDispatchPlan` wholesale with raw Prefect Deployments: rejected because Prefect does not model immutable domain scope freezing, backlog snapshots, or source-classification authority.
