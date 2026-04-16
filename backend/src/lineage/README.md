# Lineage provider layer (mock → Aristotle)

BFF **routes and JSON shapes stay stable**. Lineage **data** is loaded through two ports:

| Port | Role | Mock today | Aristotle later |
|------|------|------------|-----------------|
| **`LineageMetadataPort`** | Read edges + entity catalog | `mockLineageStore` | HTTP/gRPC to Aristotle (or sync job into cache) mapped to the same internal record types in `types.js` |
| **`LineageMutationPort`** | Manual adds + soft deletes | In-memory `manual*` arrays + `removedEdgeIds` | Remote mutations or workflow queue; must still honor `POST /lineage/edges` contract |

## Wiring

- **`registry.js`** — `getLineageMetadataPort()` / `getLineageMutationPort()` / `getLineagePorts()`. Chooses implementation from `LINEAGE_PROVIDER` (default `mock`). `aristotle` currently logs a warning and **uses mock** until a real adapter is registered.
- **`providers/mockLineagePorts.js`** — `createMockLineagePorts()` wraps existing store functions. **Do not remove**; keep for local dev and tests.

## Replacing mock with Aristotle (later)

1. Add **`providers/aristotleLineagePorts.js`** exporting e.g. `createAristotleLineagePorts({ baseUrl, apiKey, fetchImpl })` that returns `{ metadata, mutations }` satisfying the JSDoc contracts on `LineageMetadataPort` and `LineageMutationPort` in `src/types.js`.
2. Implement **`metadata.getDatasetEdges()`** (and distribution/column/entities) by calling Aristotle APIs and **mapping** responses into `DatasetEdgeRecord`, `DistributionEdgeRecord`, `ColumnEdgeRecord`, and `EntityRecord` shapes so **`lineageGraphService`**, **`columnLineageService`**, **`impactService`**, and **`entityService`** stay unchanged.
3. Implement **`mutations`** per product rules (direct API, async approval, or no-op with 501) while keeping **`applyLineageEdgeOperations`** behavior compatible with the frontend or returning explicit errors.
4. Update **`registry.js`** `resolvePorts()` to return `createAristotleLineagePorts(...)` when `LINEAGE_PROVIDER=aristotle` and config is present.
5. Call **`resetLineagePortsCache()`** in tests when switching env between cases.

## Service → adapter map (what became an adapter boundary)

These **services** are the orchestration layer; they now depend on ports instead of importing the store directly:

- `lineageGraphService.js` — metadata only  
- `columnLineageService.js` — metadata only  
- `impactService.js` — metadata only  
- `entityService.js` — metadata only  
- `lineageEdgeService.js` — metadata + mutations  
- `lineageController.js` — metadata for existence checks only  

`mockLineageStore.js` remains the **implementation detail** of the mock provider, not the public API of the BFF.
