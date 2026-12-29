---
name: koka-current-development
description: Implement, debug, or migrate Koka language code using a verified compiler and matching standard library. Use for .kk code, Koka effects, compiler errors, and Koka toolchain upgrades; not for unrelated projects that merely mention Koka.
---
# Koka development

Produce small, readable modules that compile and behave correctly on the selected backend. Follow the project's actual contracts and the user's requested scope.

## Resolve the toolchain

For this project the user requires the latest stable Koka release. Check the official [latest release](https://github.com/koka-lang/koka/releases/latest), then compare the installed compiler, project pin, and standard library. Never infer the compiler version from the editor extension version.

Run `node scripts/check-toolchain.mjs --compiler <executable> --expected <project-version>`. It reports mismatches without installing or editing anything. An offline run checks the pin only and must not be described as verifying latest. If no project pin exists, resolve the stable release first, record it, then validate the compiler.

Latest means the current official stable release at an explicit check time, not an unpinned download on every build. A newer release starts a bounded migration: compare release notes, compile probes, run project checks, update the pin and docs together. Do not silently fall back to an older compiler to obtain green checks. Preserve an existing supported branch when the user did not authorize its migration.

Use the installed version's standard library and tagged source for unfamiliar syntax, names, extern conventions, and effect signatures. Do not transplant APIs from Haskell, TypeScript, historical tutorials, or development branches.

A matching version banner does not authenticate a compiler binary. For a newly obtained toolchain, record the official asset URL and digest and compare them before execution; inspect inherited Koka options/library overrides. Keep compiler, standard library and runtime from the same selected distribution. Do not run a downloaded installer merely because a README suggests it.

## Implement

Read [language-and-quality.md](references/language-and-quality.md) when designing types, effects, or reviewing a nontrivial change.

- Model domain alternatives with explicit data types; prefer exhaustive matching to catch-all success paths.
- Keep pure transformations separate from host interaction. Annotate public contracts with useful types/effects; let local inference do its job.
- Introduce an abstraction when it removes actual duplication or isolates a changing boundary. Do not generate a generic framework for one operation.
- Treat foreign declarations as promises to the compiler that need runtime verification. Do not mark effectful host work pure, or erase effects with unsafe casts to make it compile.
- Comments explain invariants, ownership, or a surprising decision. Names describe the domain. Errors identify the failed operation and a useful next action without dumping source text or secrets.
- No fabricated APIs, ignored errors, placeholder returns, empty success catches, or dead fallback paths in delivered code.

## Verify

First compile the smallest changed module; then exercise behavior and the affected integration. Use the project's selected backend. JS success does not prove C support, and a Node test does not prove VS Code compatibility.

The examples under `assets/probes` are compatibility probes, not an application template. Run `node scripts/run-probes.mjs --compiler <executable> --expected <version> --work-dir <task-owned-directory>` when checking or upgrading this skill's baseline. It runs positive, negative, effect-handler, library-export, and synchronous foreign-call probes with Node. Do not execute modified or untrusted probes without reviewing them. For changes to release validation, run `node --test scripts/check-toolchain.test.mjs`. The runner's generated entry names are checked assumptions for the tested release: if they change, investigate the compiler output rather than guessing a successful fallback.

Report actual commands, version/backend, passes, failures and unavailable checks. A compiler failure for a missing import is not evidence that a negative type/effect test passed. Do not claim complete absence of bugs from a finite test run.

