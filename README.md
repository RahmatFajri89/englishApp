# Personalized English Learning App

A single-user PWA that helps an Indonesian speaker improve English speaking and writing.
Built with React 18 + TypeScript + Vite, Tailwind, Zustand, Dexie, Workbox.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Start Vite dev server |
| `npm run build` | TypeScript project build + Vite production build |
| `npm run preview` | Preview the production build locally |
| `npm run test` | Run unit + property tests once via Vitest |
| `npm run test:property` | Run property-based tests only (`src/tests/property`) |
| `npm run test:e2e` | Run Playwright end-to-end tests |
| `npm run lint` | Run ESLint over the project |
| `npm run typecheck` | Run TypeScript project-wide type checking |

## Module layout

```
src/
├── ui/         React UI components, pages, providers, i18n
├── core/       Zustand stores, hooks, router
├── domain/     Pure domain logic (no DOM/fetch/IndexedDB)
├── ai/         AI/ML integration adapters and orchestrator
├── storage/    Dexie/IndexedDB schema and repositories
├── pwa/        Service worker glue and PWA install handling
└── tests/
    ├── unit/      Vitest unit tests
    ├── property/  Vitest + fast-check property-based tests
    └── e2e/       Playwright end-to-end specs
```

See `.kiro/specs/personalized-english-learning-app/` for full requirements,
design, and task plan.
