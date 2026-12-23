# Plan: Where'd It Go (Build Break)

**Outcome:** a shared household memory on Convex. A question may guess, a change may not.
**Deadline:** Build Break week 2 closes Sunday 2026-12-27, 11:59 PM PT.
**Owner:** Waku builds, Alex approves partner accounts, commits, pushes and submits.
**Done-check:** each unit has passing tests and a working demo path before the next starts.

## Units (each one ships on its own)

| # | Unit | Proof it works | Status |
|---|---|---|---|
| 1 | Core memory: items, append-only journal, write gate, proposals, undo, overdue | `npm test` covers the "book vs presents" bug and ambiguity | done (11 tests) |
| 2 | Web UI: ask, save, live proposal cards, history | typecheck + manual run against dev deployment | built; browser click-through pending |
| 3 | WorkOS AuthKit: household sign-in, adult vs kid role, surprise items hidden from kids | sign-in works; a kid account cannot read surprise items (test) | done 2026-12-23: real sign-in on dev created 1 adult member from a WorkOS token; 4 tests. Prod redirect/CORS still needed at deploy (unit 5) |
| 4 | Photon iMessage: text the memory | a test message round trip on a test number | done 2026-12-23: real iMessage answered from Convex memory via `@photon-ai/convex` webhook on dev; Node worker retired; 17 tests. Prod needs its own Photon webhook, secrets and allowlist (unit 5) |
| 5 | Deploy: Convex prod + static hosting, public GitHub repo under cloudlabworks | live URL loads; `hackathon.md` check passes | done 2026-12-23: public repo, Pages live (200), Convex prod + WorkOS redirect/CORS + Photon prod webhook; dev webhook off. Joined prod, phone linked, submitted 2026-12-23 (in review) |

## Rules the code must keep

1. Reads may fuzzy-match and must say when they are unsure.
2. Writes act only on an item whose own name matches. Unclear matches become a proposal a person confirms.
3. Nothing is deleted. Undo writes a reversing journal entry.
4. "Nothing saved" is a real answer, never a guessed place.
5. Demo data is a made-up household. No real family data in this repo.

Inspiration: "We Asked It to Lend a Book. It Lent Out the Kids' Presents" by @soumyadeepdey and Md Haaris Hussain (dev.to). Concept credit only; code written from scratch.
