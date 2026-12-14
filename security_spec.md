# Security Specification — Família Kissukidi

## 1. Data Invariants
1. Every document ID (`treeId`, `personId`, `relationId`, `messageId`, `clientId`) must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
2. Subcollections (`/persons`, `/relations`, `/chatMessages`, `/privateMessages`, `/presence`) cannot exist without an existing parent `/trees/{treeId}` document (`exists(...)`).
3. Mutations to `/persons` and `/relations` are rejected when the parent tree's `publicRole` is `'viewer'`.
4. All payloads enforce strict allowlisted keys (`keys().hasAll` + `keys().hasOnly`), explicit type checks, and strict string/array bounds to prevent shadow fields or resource exhaustion.
5. Collaborative link access is explicitly accountless ("Não é necessário criar conta") per user requirements.

## 2. Adversarial Payloads Blocked
1. Arbitrary unknown top-level collection write -> blocked by default-deny catch-all.
2. Oversized document ID (>128 chars) or path traversal characters -> blocked by `isValidId()`.
3. Shadow key injection (`isAdmin: true`) on `/trees/{treeId}` -> blocked by `keys().hasOnly(...)`.
4. Shadow key injection on `/persons/{personId}` -> blocked by `keys().hasOnly(...)`.
5. Invalid `lifeStatus` enum (`'unknown'`) -> blocked by `in ['alive', 'deceased', 'missing']`.
6. Empty `firstName` or `firstName` > 120 chars -> blocked.
7. Oversized `photoUrl` (> 450KB) -> blocked.
8. Missing parent tree on person create -> blocked by `exists(/databases/.../trees/$(treeId))`.
9. Person write when tree `publicRole == 'viewer'` -> blocked by `get(...)` parent role gate.
10. Invalid `kind` on relation -> blocked by enum check.
11. Chat message with `text.size() > 4000` -> blocked.
12. Changing immutable `id` during update -> blocked by `incoming().id == existing().id`.
