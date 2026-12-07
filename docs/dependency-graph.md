# Module Dependency Graph

All 10 modules form a strict **Directed Acyclic Graph (DAG)** with **zero circular dependencies**.

## Inter-Module & Layer Dependency Matrix

| Module | Module Dependencies | Layer Dependencies |
| :--- | :--- | :--- |
| `auth` | *(none)* | `infrastructure` |
| `state-engine` | *(none)* | `infrastructure` |
| `administration` | *(none)* | `infrastructure`, `shared` |
| `analytics` | *(none)* | `infrastructure`, `shared` |
| `eligibility` | `state-engine` | `infrastructure` |
| `documents` | `administration` | `infrastructure`, `shared` |
| `communications` | `administration` | `infrastructure`, `shared` |
| `students` | `administration`, `auth` | `infrastructure`, `shared` |
| `placements` | `administration`, `auth`, `eligibility`, `state-engine`, `students` | `infrastructure`, `shared` |
| `applications` | `placements`, `state-engine`, `students` | `infrastructure`, `shared` |

## Mermaid Architecture Graph

```mermaid
flowchart TD
  App["App Router Pages & Layouts (src/app)"] --> ModulesPublic["Module Client Entries (@/modules/*/index)"]
  App --> Shared["Shared Layer (src/shared)"]
  Api["Next.js API Routes (/api/rpc, /api/auth/session, ...)"] --> ServerRegistry["RPC Service Registry (src/server/index.ts)"]
  Api --> AuthServer["modules/auth/server"]
  ServerRegistry --> ModulesServer["Module Server Entries (@/modules/*/server)"]

  subgraph DomainModules["Domain Modules (DAG)"]
    applications --> placements
    applications --> stateEngine["state-engine"]
    applications --> students
    placements --> eligibility
    placements --> stateEngine
    placements --> students
    placements --> administration
    placements --> auth
    eligibility --> stateEngine
    students --> administration
    students --> auth
    documents --> administration
    communications --> administration
    analytics
  end

  ModulesServer --> Infra["Infrastructure (database, storage, queue, integrations)"]
  Infra --> Config["Config (src/config/env.ts)"]
```
