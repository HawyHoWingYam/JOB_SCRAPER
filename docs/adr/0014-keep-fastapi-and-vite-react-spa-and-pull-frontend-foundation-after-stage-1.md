# Keep FastAPI and Vite React 19 SPA and pull Frontend Foundation immediately after Stage 1

Status: accepted

The backend remains Python `FastAPI` and the frontend upgrades the existing `Vite + React 19` single-page application in place using `TypeScript` (`allowJs: true`), `openapi-typescript` (`openapi-fetch` / `openapi-react-query`), `TanStack (Router / Query / Table / Virtual)`, `shadcn/ui`, and `Tailwind CSS v4`. Execution pulls Stage 6 Slice 0 (Typed Foundation & OpenAPI Codegen) and Slice 1 (5-Workspace Shell, `Jobs` Master-Detail Explorer, and `Companies`) forward immediately after Stage 1 so Stages 3 (`JobStreet SG`), 4 (`LiteLLM`/`PydanticAI` + `Prefect` + `Company Industry`), and 5 (`LinkedIn` + `Hiring Leads` Inbox) author new UI once in `.tsx` instead of modifying legacy `.jsx` twice; Slice 2 (`Collection`) and Slice 3 (`AI & Leads`, `Overview`, `Settings`, legacy `.jsx`/`.css` retirement) execute after Stage 5.

## Considered Options

- Introduce `NestJS` as backend or BFF: rejected because core scraping (`Scrapling`, `curl_cffi`, `Patchright`/`Camoufox`, `JobSpy`), orchestration (`Prefect`), and AI (`LiteLLM`, `PydanticAI`, `sentence-transformers` ONNX) are Python-native, ~83k LOC and 1,800+ Python tests already exist, and `FastAPI` -> `openapi-typescript` already provides end-to-end TypeScript type safety without a cross-language hop.
- Migrate frontend to `Next.js` (App Router): rejected because this is a trusted-local single-operator research and operations workstation needing neither public Google SEO nor SSR cold-start rendering, whereas upgrading `Vite + React 19` supports incremental Strangler-Fig `.jsx` -> `.tsx` migration, zero `'use client'`/hydration overhead, and lightweight static container serving.
