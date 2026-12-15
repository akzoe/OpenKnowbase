---
name: "Admin backend UI redesign"
overview: "Redesign the operations workspace (/admin/*) and theme the Payload CMS admin in one coherent modern SaaS admin direction, chosen by the user on 2026-12-14. Cool light content surfaces, dark slate sidebar navigation, dense professional records. Keep every accessibility semantic and behavior that e2e tests rely on. Verify with lint/typecheck/vitest locally, visual review in the wf-ubuntu preview, and a full wf-ubuntu CI pass."
todos:
  - "[done] Redesign operations workspace layout, tokens, and components (worker: ops-ui)"
  - "[done] Theme the Payload CMS admin via (payload) custom.scss and admin options (worker: payload-theme)"
  - "[done] Integrate, run lint + typecheck + vitest locally"
  - "[done] Visual verification with browser screenshots on the wf-ubuntu preview (admin pages and Payload admin)"
  - "[done] Full wf-ubuntu CI acceptance pass; record evidence in docs/verification.md"
isProject: false
---

# Plan

name: Admin backend UI redesign

overview: Modern SaaS direction chosen by the user on 2026-12-14. Scope: both the operations workspace pages and the Payload CMS admin. Constraints: keep all existing functionality, server actions, URL/query contract, and the accessibility roles/names that Playwright tests assert (nav aria-label 管理后台, h1 per section, article per record, role=status/alert notices, summary texts, button names). No new runtime dependencies unless justified. Chinese UI copy stays unchanged.

todos:
  - [x] Redesign operations workspace layout, tokens, and components (worker: ops-ui)
  - [x] Theme the Payload CMS admin via (payload) custom.scss and admin options (worker: payload-theme)
  - [x] Integrate, run lint + typecheck + vitest locally
  - [x] Visual verification with browser screenshots on the wf-ubuntu preview (admin pages and Payload admin)
  - [x] Full wf-ubuntu CI acceptance pass; record evidence in docs/verification.md
