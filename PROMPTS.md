# Prompts Log — The Agent Trio

## Part 1: Build Prompts Used During Development

1. **"Make a prototype based on The Agent Trio Participant Help Kit PDF."**
   - Produced the initial 3-agent AI Event Planner (Mastermind, Workhorse, Devil's Advocate), max 3 rework rounds, mistake log, and human approval gate.
2. **"Rearrange the page: event form on the left, agent cards/pipeline on the right, move approval above activity feed once finished."**
   - Produced the two-column workflow layout and dynamic results-first completion state.
3. **"Highlight active agent card with glowing border, loading animation, and Idle/Working/Done colors; improve readability."**
   - Produced distinct status indicators, contrast improvements, and collapsible mistake/activity panels.
4. **"Change budget from USD to INR (₹) everywhere and make the whole page responsive on mobile."**
   - Produced `en-IN` currency formatting, `₹` inputs/exports, and mobile-responsive grids and controls.
5. **"Completely redesign into a clean light off-white 3-screen UI with deep orange accent, vertical timeline, SVG donut chart, and fixed Approve bar."**
   - Produced `StartScreen.tsx`, `WorkingScreen.tsx`, and `ResultScreen.tsx` with smooth screen transitions.
6. **"Rebuild the engine to match AGENT_ENGINE.md, separate prompts into individual files, add Plan Health Score, live debate, PDF download, Saved Plans, Inline Editing, Invites, What-If Scaler, `.ics` export, Zod validation, and provider fallback."**
   - Produced `src/engine/`, `src/lib/{validators,plan-math}.ts`, `api/agent.ts`, `src/utils/*.ts`, `SPEC.md`, `scripts/`, and `README.md`.
7. **"Audit and improve Code Quality, Security, Efficiency, Testing, Accessibility, and Problem Statement Alignment."**
   - Produced `React.lazy` code-splitting + dynamic PDF import (55% smaller initial JS bundle), `src/lib/cache.ts` (TTL cache), `src/lib/errors.ts`, `src/lib/rateLimit.ts`, `Promise.all` parallel revision re-checks, split `src/components/result/*`, Vercel security headers, Dependabot config, strict ESLint + Prettier, and Vitest + `axe-core` test suites (`tests/`).

---

## Part 2: Agent System Prompts (`src/engine/prompts/`)

Each agent prompt lives in its own file with **Role**, **Task**, **Rules**, and **Output Format** (JSON-only).

### 1. The Mastermind ([`src/engine/prompts/mastermind.ts`](src/engine/prompts/mastermind.ts))
- **Produces:** `{ "steps": [{ "id": "schedule|budget|checklist", "instruction": "...", "rules": ["..."] }] }`
- **Rules:** Breaks the brief into 3 ordered steps with 3–5 acceptance rules; never executes the steps itself.

### 2. The Workhorse ([`src/engine/prompts/workhorse.ts`](src/engine/prompts/workhorse.ts))
- **Produces:** Step-specific `{ "items": [...] }` matching Schedule (`start`, `end`, `title`, `owner`), Budget (`category`, `amount`, `note`), or Checklist (`task`, `owner`, `due`).
- **Rules:** Follows acceptance rules, preserves valid items, and fixes all issues from Code Checks, Devil's Advocate, or Human Revision.

### 3. Devil's Advocate ([`src/engine/prompts/devilsAdvocate.ts`](src/engine/prompts/devilsAdvocate.ts))
- **Produces:** `{ "verdict": "pass" | "fail", "issues": [{ "severity": "critical|major|minor", "problem": "...", "fix": "..." }] }`
- **Rules:** Flags real broken rules, missing essentials, unrealistic costs/timings, or safety risks; fails only for `critical` or `major` issues.
