---
name: koka-review-docs
description: Audit Koka code, SDK contracts, or Koka project documentation for correctness, maintainability and usable examples. Use for explicit review, documentation or release-readiness work; not automatically for every small code edit.
---
# Koka review and documentation

Review the requested scope and the actual files. Do not infer working behavior from a plan, previous review, source comments, or a successful mock.

## Audit

Trace a requirement through its implementation, error boundary and observable test. Start with reproducible defects and violated contracts, then examine the uncertain assumptions. Use the verified compiler and matching API sources for language-specific claims.

Classify each finding: confirmed defect, unverified risk, accepted limitation or unavailable check. Record severity, a concrete trigger, expected/actual behavior, location, and the smallest relevant verification. Prioritize incorrect output, unsafe host operations, lost failures and resource leaks above cosmetic preferences.

Reject fixes that weaken validation, disable discovery or change the expected output merely to agree with the implementation. A negative compile check must fail for the intended type/effect reason. Reuse successful evidence only if code, dependencies, configuration and fixtures still match.

Keep the user's architecture unless a demonstrated problem requires changing it. Good style means clear responsibility, domain names, small public surface, explicit errors and comments explaining invariants. Do not introduce generic layers, blanket bans on syntax, or arbitrary function-length quotas.

## Documentation

Read [docs-contract.md](references/docs-contract.md) when creating or changing project documentation. Write for a specific reader and action. Lead with what to do and the result; explain only the decisions the reader needs.

Document implemented behavior separately from proposals and limitations. Never invent a command, import, function, output or support claim. Compile runnable Koka examples on the pinned release; test documented commands from a clean consumer setup. Label conceptual pseudocode so it cannot be mistaken for working API.

Keep shared examples and version data in one source. Documentation changes travel with the relevant API or behavior change. Review links, terminology, code fences and error examples.

## Delivery

Give the main outcome, what changed, actual checks and remaining gaps. State whether a fix is in documentation, local code, an installed artifact or a deployed release. Do not claim zero bugs, complete security or a guaranteed future model behavior. Do not add authorship declarations, signatures or hidden markers unless requested.

