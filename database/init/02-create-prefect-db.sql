-- Provision dedicated Prefect 3 metadata database inside shared postgres-db (ADR-0010).
SELECT 'CREATE DATABASE prefect'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'prefect')\gexec
