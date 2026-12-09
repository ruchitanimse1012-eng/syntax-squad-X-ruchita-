<img width="2940" height="1680" alt="image" src="https://github.com/user-attachments/assets/a31310fd-ed53-46c7-b586-6440eed09e69" />
# The Agent Trio — AI Event Planner

[![License: MIT](https://img.shields.io/badge/License-MIT-ea580c.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-blue.svg)](tsconfig.json)
[![React](https://img.shields.io/badge/React-19-61dafb.svg)](package.json)
[![PromptWars x Syntax Squad](https://img.shields.io/badge/Hackathon-PromptWars%20x%20Syntax%20Squad-1c1917.svg)](SPEC.md)

## 1. One-line pitch
Three collaborating AI agents—**The Mastermind**, **The Workhorse**, and **Devil's Advocate**—turn an event brief into a code-verified, human-approved INR (`₹`) schedule, budget split, and execution checklist.

---

## 2. Live link & documentation
- **Live App:** `[Add your deployed Vercel URL here]`
- **GitHub Repository:** https://github.com/ruchitanimse1012-eng/syntax-squad-X-ruchita-
- **System Specification:** [`SPEC.md`](SPEC.md)
- **Prompts Log:** [`PROMPTS.md`](PROMPTS.md)

---

## 3. The problem
Single-prompt AI event planners routinely hallucinate overlapping schedules, overshoot budgets, forget contingency reserves, and omit dietary or safety logistics. Event organizers need deterministic verification and human sign-off before committing to vendors or guests.

---

## 4. What it does
1. **Event Brief Input (`StartScreen`):** Enter event type, date, INR (`₹`) budget, guest count, and notes—or click a sample chip (`PromptWars Hackathon`, `Startup Team Offsite`, `Rooftop Milestone Party`).
2. **Task Decomposition (`The Mastermind`):** Breaks the brief into three ordered steps (`schedule`, `budget`, `checklist`) with 3–5 acceptance rules each.
3. **Step Execution (`The Workhorse`):** Produces each deliverable sequentially, receiving earlier approved outputs forward.
4. **Deterministic Code Checks + Live Debate (`Devil's Advocate`):** Runs plain-code overlap, budget cap, 5–10% reserve, and due-date checks (`src/lib/validators.ts`) before Devil's Advocate reviews soft risks—sending flawed drafts back for up to **3 rework rounds per step** while updating a real-time **Plan Health Score (0–100)**.
5. **Human Approval, Inline Edits & Exports (`ResultScreen`):** Pauses at a fixed bottom approval bar where you can edit inline (with live code checks), run a **What-If Guest & Budget Simulator**, request a targeted step revision, or approve and export to **PDF**, **Calendar (`.ics`)**, **Markdown**, **JSON**, and **Guest Invite / Vendor Brief** drafts.

---

## 5. What makes it different
- **Plain-Code Math & Guardrails:** Schedule overlap detection, INR budget totals, 5–10% contingency reserve checks, and checklist due-date rules run deterministically in TypeScript (`src/lib/validators.ts`, `src/lib/plan-math.ts`), never inside the LLM.
- **Zod Schema Validation + Automatic Provider Fallback:** Every model response is validated with Zod (with 1 bad-JSON retry) and falls back from **Gemini → OpenAI backup → clearly labeled Offline Sample Backup** if live providers fail.
- **Visible Debate & Health Score:** Users watch Devil's Advocate challenge drafts and Workhorse respond with fixes live, while tracking the Plan Health Score rise after each verified fix.

---

## 6. Requirement coverage

| Requirement | File / Feature |
| --- | --- |
| Event brief form + sample chips | `src/components/StartScreen.tsx`, `src/engine/prompts/index.ts` |
| 3 distinct agents + max 3 rework rounds | `src/engine/orchestrator.ts`, `src/engine/prompts/*.ts` |
| Plain-code math, dates & validators | `src/lib/plan-math.ts`, `src/lib/validators.ts` |
| Zod schema checks + 1 bad-JSON retry | `src/lib/validators.ts`, `src/engine/serverClient.ts` |
| Provider fallback (Gemini → OpenAI → Offline) | `src/engine/serverClient.ts`, `api/agent.ts`, `src/engine/backupEngine.ts` |
| Live agent view, debate feed & Health Score | `src/components/WorkingScreen.tsx` |
| Mistakes caught & fixed log | `src/components/ResultScreen.tsx` |
| Human approval + targeted step revision | `src/components/ResultScreen.tsx`, `runRevisionWorkflow` |
| Schedule timeline, ₹ Donut Chart, Checklist | `src/components/ResultScreen.tsx` |
| PDF, `.ics`, Markdown, JSON, Invites, Scaler, Saved History, Compare | `src/utils/*.ts`, `src/components/ComparePlansModal.tsx` |

---

## 7. How it works

### Architecture & Rework Flow
```mermaid
flowchart LR
    U[Event Brief] --> V0[Input Validation]
    V0 --> M[The Mastermind]
    M --> W[The Workhorse]
    W --> C[Code Checks + Zod]
    C --> D[Devil's Advocate]
    D -->|Critical / Major Issues: max 3 rounds| W
    D -->|Pass or Flagged at Round 3| H{Human Approval Bar}
    H -->|Request Revision on Step| W
    H -->|Approve| E[PDF / ICS / MD / JSON + Saved History]
```

### Multi-Agent Debate Sequence
```mermaid
sequenceDiagram
    participant U as User
    participant M as The Mastermind
    participant W as The Workhorse
    participant V as Code Checks & Zod
    participant D as Devil's Advocate

    U->>M: Event Type, Date, Budget (INR), Guests, Notes
    M-->>W: 3 Ordered Steps + Acceptance Rules
    loop For each step (schedule, budget, checklist) - max 3 rounds
        W->>V: JSON Draft (uses earlier approved outputs)
        V->>D: Deterministic Check Issues + Draft
        alt Critical or Major Issues Found
            D-->>W: Challenge + Required Fixes (Health Score dips)
        else No Blocking Issues
            D-->>U: Verified Pass (Issues marked Fixed, Health Score rises)
        end
    end
    U->>U: Human Review, Inline Edit, or Targeted Revision
```

### Provider Fallback & Offline Reliability
```mermaid
flowchart TD
    R[Server AI Call] --> G[Primary: Gemini via /api/agent]
    G -->|Success + Zod Valid| OK[Return Structured JSON]
    G -->|Timeout / Error / Invalid Schema| O[Backup: OpenAI via /api/agent]
    O -->|Success + Zod Valid| OK
    O -->|Unavailable / 503| B[Offline Sample Backup - Demo Mode]
```

### Key Files
```text
├── api/agent.ts                    # Server-side Gemini/OpenAI proxy (keys stay on server)
├── scripts/
│   ├── test-validators.ts          # 20 unit tests for math, dates, code checks & Zod schemas
│   └── smoke.ts                    # End-to-end orchestrator, revision, PDF & ICS smoke test
├── src/
│   ├── lib/
│   │   ├── plan-math.ts            # Deterministic time, budget, reserve & Health Score math
│   │   └── validators.ts           # Zod schemas & deterministic schedule/budget/checklist checks
│   ├── engine/
│   │   ├── orchestrator.ts         # 3-step loop, max 3 rounds, events & revision workflow
│   │   ├── serverClient.ts         # 30s timeout, retries, Zod validation & provider fallback
│   │   ├── backupEngine.ts         # Offline deterministic fallback (clearly labeled Demo Mode)
│   │   └── prompts/                # Separate Role/Task/Rules/Format files per agent
│   ├── components/
│   │   ├── StartScreen.tsx         # Brief form, sample chips, Saved Plans & Compare modal
│   │   ├── WorkingScreen.tsx       # 3-agent arrow row, Plan Health Score & live debate feed
│   │   └── ResultScreen.tsx        # Vertical timeline, ₹ Donut chart, Checklist, Invites & Approve bar
│   └── utils/                      # exportPdf.ts, exportIcs.ts, savedPlans.ts, shareTemplates.ts
├── SPEC.md                         # 3-line problem, requirement table & shared types contract
└── PROMPTS.md                      # Build prompt log & structured agent prompts reference
```

---

## 8. Stack
- **Frontend:** React 19, TypeScript 5.8, Vite 6, Tailwind CSS v4, Lucide Icons
- **Validation & Math:** Zod v4, TypeScript (`src/lib/validators.ts`, `src/lib/plan-math.ts`)
- **AI & Serverless Proxy:** Vercel Serverless Function (`/api/agent`) supporting Google Gemini and OpenAI + Offline Sample Backup
- **Exports & Storage:** `jspdf` (PDF), RFC-5545 `.ics` calendar export, Markdown, JSON, browser `localStorage`

---

## 9. Run locally

```bash
git clone https://github.com/ruchitanimse1012-eng/syntax-squad-X-ruchita-.git
cd syntax-squad-X-ruchita-
npm install
cp .env.example .env.local   # Optional: add GEMINI_API_KEY or OPENAI_API_KEY
npm run dev
```

Run tests, lint, typecheck, and production build:

```bash
npm run typecheck
npm run lint
npm run format:check
npm run test:coverage
npm run build
```

> **Bundle Optimization & Quality Audit:** Lazy-loading secondary screens/modals (`React.lazy`) and dynamically importing `jspdf` reduced the initial JS bundle from `836.14 kB` (`257.84 kB` gzip) to `375.73 kB` (`115.40 kB` gzip). Added in-memory TTL caching (`src/lib/cache.ts`), parallel post-revision re-checks (`Promise.all`), strict ESLint (`--max-warnings=0`), Prettier, sliding-window rate limiting (`src/lib/rateLimit.ts`), Vercel security headers (`vercel.json`), Dependabot (`.github/dependabot.yml`), and `axe-core` accessibility tests.

---

## 10. How I used AI
AI was used to scaffold the 3-screen React UI, author separate structured system prompts (`Role`, `Task`, `Rules`, `Output Format`), refine the offline sample backup engine, and write unit/smoke test harnesses. All business rules, date/budget math, and Zod validations were implemented in plain TypeScript (`src/lib/validators.ts`, `src/lib/plan-math.ts`) and verified with automated tests.

---

## 11. Limits and future work
- **Server keys required for live AI:** Without `GEMINI_API_KEY` or `OPENAI_API_KEY` set on the server, runs automatically fall back to the clearly labeled Demo Mode backup engine.
- **PDF currency label:** `jspdf`'s built-in Helvetica font prints `INR` instead of the Unicode `₹` glyph (`src/utils/exportPdf.ts`).
- **Local storage persistence:** Saved plans are stored in browser `localStorage` rather than a multi-user backend database.

---

## 12. License
[MIT License](LICENSE)
