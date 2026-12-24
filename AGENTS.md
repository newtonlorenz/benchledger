# BenchLedger contributor guidance

Applies throughout this repository. How assistants use a running BenchLedger is
in skills/benchledger/SKILL.md and docs/connect.md; read them when changing that
behaviour. Skill instructions are workflow helpers, not authority to override
platform, security or approval boundaries.

## Outcome and architecture

BenchLedger is a workshop's memory, shared by a person and every AI assistant
they build with (PRODUCT.md, docs/strategy.md). Preserve the distinction between
what is owned, what is confirmed usable, what a project requires, and what
genuinely needs sourcing. Keep the app simple, and show identity, uncertainty and
who did it when that matters to a decision.

packages/core holds the contract, operations, rules, storage and file reading.
apps/server is transport, access, MCP, OAuth and the command line. apps/web is the
app; follow DESIGN.md. docs/architecture.md explains the parts. Every surface goes
through Bench.run(). Write only through store.write(), so every change has an
author and can be undone; keep stock events append-only and revision checks
intact. Never fix a failure by weakening a security invariant.

## Work on the requested change

Inspect branch/worktree state, nearby code, relevant instructions and existing
tests. Preserve unrelated changes. Use a focused branch from current main
(codex/ prefix for Codex-created branches), never direct commits to main.
Proceed on reversible work within the authorised task; ask only when a missing
answer materially changes correctness, risk or scope. Do not turn a small edit
into a full project lifecycle, redesign or deployment.

Use actual advertised tools and current schemas. A reference to a service is
not a live connection. Report the specific blocked step and continue independent
safe work. Delegate only with available tools, separate ownership and a real
benefit; the lead remains responsible for integration and verification.

## Verification and contribution

Use Node.js 24 and npm 11; install from the lockfile with npm ci. For behaviour
changes, write/update the smallest useful regression test and run focused
checks while iterating. Preserve the 80% coverage thresholds.

Run npm run public:check before sharing source and npm run check before
requesting review. Required GitHub checks remain authoritative. Never present
unrun, stale or failed checks as passing. Where execution is unavailable, keep
the contribution draft and state which gates are outstanding. Review the final
diff separately for private data, unintended files and broken references.

Use focused commits and pull requests, with the outcome, exact checks/results,
security impact and rollback notes. Push, PR, merge and release require user
authorisation; approval for one does not authorise deployment. Follow
CONTRIBUTING.md for the detailed workflow.

## Privacy and external effects

This repository is public: synthetic fixtures only. Never commit real inventory,
orders, email identifiers, private project files, hosts/addresses, local paths,
credentials, environment files, databases, logs, backups or private tool output.
Secrets and persistent runtime data stay outside the checkout.

Purchasing, publication, deployment, credential changes, destructive cleanup,
printer control/heating, firmware flashing and physical tests require explicit
human approval. Remote integration is read-only unless separately authorised.
Check health/readiness and deployed identity; reachability is not revision
parity. Do not inspect remote secrets or alter containers, volumes or databases
as an incidental fix.

Update the contract descriptions, skill, app and docs together when behaviour
changes. Preserve offer source/time, package quantities, price/currency, reuse
alternatives and uncertainty about stock. Shopping is a proposal, never
purchase authority. Store dated findings in task/PR records, not as permanent
instructions. Finish with what changed, what was verified and any real blocker.
