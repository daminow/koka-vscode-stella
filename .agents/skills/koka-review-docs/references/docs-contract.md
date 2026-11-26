# Documentation contract

Choose the smallest set of documents that serves actual readers. Do not produce every document for a prototype.

| Reader task | Document | Acceptance |
| --- | --- | --- |
| Install and try an extension | README quick start | Clean-profile installation and expected first action |
| Write an extension in Koka | Tutorial with one small example | Builds as an external SDK consumer |
| Use a public API | API reference | Signature, effects, result/errors, ownership and callback semantics |
| Understand a boundary | Architecture note | Responsibilities and one real request/error path |
| Build and verify changes | Contributor guide | Exact tools and commands work on the stated profile |
| Resolve a failure | Troubleshooting | Symptom, diagnostic step, fix and relevant limitation |
| Upgrade | Compatibility/release note | Old/new versions, breaking changes and validated migration |

Use the project's chosen documentation language; keep identifiers unchanged. Explain an unfamiliar term once. Avoid marketing, repeated introductions and exhaustive lists of hypothetical features. Prefer a short example plus the necessary limitation to a page of generic advice.

An API entry includes only applicable fields: signature; inputs and units; result; errors; effects; resource owner; sync/async behavior; cancellation; version/platform limits; runnable example. Do not add meaningless “not applicable” sections to every entry.

Maintain an example inventory: source path, runnable or pseudocode, required profile, expected behavior and verification status. Include snippets from checked source where practical. A regex over Markdown fences is not proof that examples build. Links and rendered tables need a separate check.

Document error messages as observable behavior; avoid unstable full stack traces and machine-specific paths. For security claims distinguish enforced controls from advice and untested assumptions.

Before release verify quick start, external-consumer tutorial, API signatures, support matrix, upgrade instructions and limitations against the same code/dependency snapshot and final package. If a check cannot run, mark it unavailable and narrow the claim.

Documentation is complete when readers can perform their supported tasks without filling in missing commands or knowing the author's environment, not when a target word count is reached.

