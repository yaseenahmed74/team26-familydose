# Team workflow: how the code got into the repository

## Branching and merging strategy

- `main` is protected: no direct pushes; every change goes in through a pull request with 1 approval.
- Each member works on their own branch, only on the files they own (see `CODEOWNERS`):

| Member | Branch | Service |
|---|---|---|
| Yaseen Ahmed | `foundation-family` | shared app + auth, Family & Member service, deployment |
| Ahmed Yasser | `medication-service` | database setup, Medication & Refill service, openFDA |
| Yazeed Aly | `adherence-service` | Reminder & Adherence service, cron Worker, emails, security layer, tests |

- Small commits with clear messages (`feat(family): ...`, `feat(medications): ...`, `test: ...`).
- Each pull request is reviewed and approved by another member before merging.
- Merge order: `medication-service` -> `foundation-family` -> `adherence-service`, then the deployment config PR
  (`deploy-config`: the real API domain in `frontend/js/config.js` and `frontend/vercel.json`).
- After every merge, Vercel automatically deploys `main` (production) and builds a preview for each open branch.

## How the services were combined into one application

All three services run inside the **same Express app** (`backend/app.js` mounts one router per service), deployed
as one Vercel Function. They never read each other's tables directly. They call each other's exported functions:

- Medication and Adherence call `familyService.canAccessMember()` before touching any member's data.
- Adherence builds the checklist from `medicationService.getActiveSchedules()` and lowers stock with
  `medicationService.deductStockForDoseQuery()` inside its transaction.
- Medication calls `adherenceService.removeFutureDoses()` when a schedule changes.

## Testing during development

1. Each member tested their own routes with `backend/requests.http` (VS Code REST Client) and Postman.
2. `tests/api-tests.js` (71 tests) was run locally before each merge, and against the deployed API after deployment.
3. Before each review: one full scenario on the live site (create family -> add member -> add medicine ->
   reminder email -> tick dose -> stock and adherence update).
