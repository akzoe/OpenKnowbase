---
name: "Reuse Payload plugins on Cloudflare"
overview: "Prove one capability in OpenKnowbase and a clean official template. Keep each product independently deployable."
todos:
  - "0 Freeze inputs and expected behavior"
  - "1 Run plugin selection and Cloudflare baseline research in parallel"
  - "2 Decide what to reuse and who owns each write"
  - "3 Integrate one candidate and exercise two consumers"
  - "4 Verify Worker behavior, regressions and rollback"
  - "5 Record the decision and hand off a repeatable recipe"
isProject: false
---

# Reuse Payload plugins on Cloudflare

Start here when selecting a plugin, testing the official template or qualifying a new version. Keep React, Next.js and Payload. Use the [official Cloudflare D1 template](https://github.com/payloadcms/payload/tree/main/templates/with-cloudflare-d1) as an independent reference application. Preserve the existing OpenKnowbase application and its product rules.

## Execution order

```text
0 ──┬─ 1A  Plugin and product fit ──────┬─ 2 ─ 3 ─┬─ 4A  OpenKnowbase CI ─┐
    └─ 1B  Template and Worker fit ─────┘         └─ 4B  Worker trials ────┴─ 5
```

The lead owns all project writes. Start A and B together with the same input record. Use at most two read-only explorers, with no delegation by either. Explorers return findings to the lead. Only the lead launches checks that create build outputs or test data. Parallel runs need separate build directories, databases, buckets and ports, plus enough host capacity. Otherwise serialize the checks. Preserve existing work and claims. This plan grants no upgrade, publication, deployment, remote migration or production access.

## 0 · Freeze inputs

Lead. Record HEAD, a digest of the uncommitted build inputs, lockfile, patches and actual tool versions. Pin the template to an upstream commit and record its dependency versions separately. Inspect its scripts and binding settings before running it. Use disposable local D1 and R2, synthetic data and separate app secrets. Keep the current preview intact.

After freezing inputs, launch the two investigations while the lead collects baseline results. Run the existing checks on the unchanged application using 4A and 4B. Capture current failures, skips, bundle size and a working user action. Run the template's own build and local Worker check separately. A template with bundled plugins is a baseline with those plugins enabled.

**Done when** both explorers have the same revision record and the lead has attached baseline observations and gaps before step 2. Resolve missing comparisons before accepting a candidate.

## 1 · Run two read-only investigations

| Lane | Question and inputs | Return to the lead |
| --- | --- | --- |
| 1A · Product | Which recurring task can an [existing plugin](https://payloadcms.com/docs/plugins/overview) remove? Trace one action from its UI or HTTP entry to the current writer. Compare R2 storage, SEO, redirects and search with existing behavior. Include a community option only for a demonstrated gap. | One row per candidate with use case, existing owner, saved work, overlaps, package and version, license, maintenance evidence, public extension point and source link. Rank by useful work removed and cost of removal. |
| 1B · Platform | What would each candidate change on Workers? Compare the pinned template with the [application config](../src/payload.config.ts), [dependency patch](../pnpm-workspace.yaml), migration chain and [Worker checks](../scripts/wf-worker.sh). | For each candidate give peer ranges, runtime dependencies, bindings, generated files, migrations, bundle risks, local test entry and unsupported or unknown paths. Mark each claim as documented, observed or unknown. |

**Done when** the lead can join both returns by package and version. Reproduce conflicting findings on the frozen inputs. Missing evidence stays unknown.

## 2 · Choose one pilot

Lead. Give each candidate one decision with a reason and evidence link. Use directly, configure through a small Payload plugin, retain the current product implementation, or defer. Prefer an existing implementation. Build a plugin only for repeated configuration or behavior that the public API cannot supply directly. Compare the resulting integration cost with keeping the current configuration.

Write a short contract before edits. Name the two consumers, public inputs and outputs, allowed dependencies, owner of each table or object, schema effects, valid and rejected actions, rollback and expected differences from baseline. A reusable plugin may accept product settings. It must build without imports from OpenKnowbase. Leave orders, grants, authentication rules and audit writes with their current owners. Refer changes in ownership, public contracts or policy exceptions for architecture review before proceeding.

**Done when** a fresh reviewer can predict the results of enabling and removing the pilot in both consumers. If no candidate removes repeated work at acceptable cost, record the rejection and proceed to 5 without a new package.

### First choice · Reuse the official R2 plugin directly

Start with [the existing registration](../src/payload.config.ts#L103-L109) for `@payloadcms/storage-r2`. The proposed deliverable is a tested configuration and reusable test cases. No wrapper is needed if the existing plugin meets the contract. If both apps already use it, compare their working setups with a plugin-disabled copy of the template. Keep the existing application registration intact. A generated client import alone cannot establish that browser-direct uploads are enabled.

| Consumer | Valid control | Failure control and evidence |
| --- | --- | --- |
| Official template | Use its permitted upload flow with a known PNG and alt text. Confirm the resulting media row, R2 bytes and retrieval after restarting the local Worker. | In a fresh isolated copy turn off the plugin. Confirm the same action creates no object in its empty R2 bucket. Record any local fallback. Restore the enabled configuration and repeat. |
| OpenKnowbase | Use a test-only fixture to prepare one known media row and its matching local R2 object. Check authorized admin retrieval through the actual media endpoint and compare the bytes after restart. | [Media](../src/collections/Media.ts) uses [private access](../src/collections/access.ts). Confirm reader access to the collection is denied and a normal admin create request is refused. Compare row and object counts before and after. Preserve the access rules. |

The [avatar endpoint](../src/app/%28frontend%29/api/v1/account/avatar/route.ts) writes directly to R2. Its tests are regression coverage only. If the media fixture cannot exercise the plugin on Workers, mark this case unverified and document the missing path.

## 3 · Integrate once, consume twice

Lead only. First reproduce the selected action and its failure control on the baseline with the same fixtures planned for the candidate. Then change only the selected integration, its tests and required generated outputs. Use Payload's public plugin configuration. Add no parallel registry. Follow the installed Next.js guide for any affected routes. Use the current [module boundary](../docs/reusable-modules.md) for plain TypeScript utilities.

1. Resolve the same pinned artifact in an isolated template copy and an OpenKnowbase candidate. Compare integrity hashes. If peer versions conflict, select a compatible template revision or record a hold. For a local package, pack once and consume that archive in both copies. Record any host-specific configuration. Keep real products independent.
2. Confirm the build sees the artifact. The [snapshot allowlist](../scripts/wf-ubuntu.sh) and [dependency image inputs](../scripts/wf-run.sh) must both include any required local package inputs. Check the image cache key too. A sibling workspace or symlink alone cannot prove a clean install. Keep the template in a separate sandbox with its own seed, readiness route and local bindings. The [existing runner](../scripts/wf-check.sh) assumes OpenKnowbase fixtures and a fixed port. Avoid remote template preview defaults.
3. Generate types and the admin import map with each app's own scripts. Inspect the diff, migrations and effective Payload configuration. Repeat generation and check for unexplained changes. For a custom plugin, test its packed public exports outside the source tree. Require the project's dependency check to reject a sample product import and point to the supported configuration input. Restore the valid example and rerun.

**Done when** both apps build from clean inputs, the actual plugin is loaded once per target, each durable value has one writer and all generated or schema changes match the contract. An already installed plugin needs a controlled comparison, not a second registration.

## 4 · Verify the frozen candidate

Lead. Freeze the exact candidate diff and artifact hashes. Give a fresh reviewer the contract, the diff and both controls. Have a separate verifier replay material findings on base and candidate with the lead running any write-producing commands.

| Lane | Run | Pass condition |
| --- | --- | --- |
| 4A · Application | On wf-ubuntu run `bash scripts/wf-ubuntu.sh ci` for OpenKnowbase. Run the template's applicable native checks in its own isolated environment. | Review lint, types, integration, build, HTTP and browser results separately. Preserve the existing test set. Verify the affected workflow and an unrelated workflow. Identify every new failure or skip. |
| 4B · Runtime | Run `bash scripts/wf-ubuntu.sh worker` for OpenKnowbase. Exercise the plugin inside the local Worker lifetime in **both** apps with separate Wrangler state. Use the same inputs as step 0. | Observe the actual endpoint or UI result, persistent state after reopening, and rejection without unintended writes. Compare bundle and runtime measurements against the baseline and target plan limits. Label unavailable metrics unknown. |

The current Worker smoke suite covers readiness, discovery, search and home. Extend the isolated trial to cover the pilot and login. On OpenKnowbase, also check entitled and unentitled reading. Run simulated purchase and refund only in an isolated sandbox that supports them. Record gaps when the Worker run lacks that capability. A Node result cannot fill a Worker gap.

**Rollback drill.** Restore the baseline artifact and configuration in each isolated copy. Verify a pre-existing record and an unrelated route after restart. If a migration is required, first test compatibility with old code on a data copy and verify the recovery procedure. Keep the decision on hold if the original data cannot be recovered.

**Done when** both lanes report against the same candidate, required controls and rollback pass, and all material findings have replay results. A missing required result blocks adoption. Local Worker evidence covers local workerd only.

## 5 · Publish the decision inside the project

Lead. Attach the candidate matrix, contract and evidence to one task. For each run record the revision, artifact digest, command, fixture, expected and observed result, exit status, evidence location and gaps. Keep static checks, Node behavior and Worker behavior separate. Link the evidence from [verification](../docs/verification.md). Update [reuse notes](../docs/reusable-modules.md) with installation, configuration, test and removal instructions for a passing candidate.

**Done when** the decision is adopt, hold or reject with a reason. For adoption, a second agent can repeat the recipe on the clean reference app without copying product code. List which files, custom patches and setup actions each consumer still needs. Count the template as a compatibility check. Claim cross-product savings only after a second real product uses the recipe. For a later upgrade, repeat from 0 on an authorized version change and keep the last verified baseline available.
