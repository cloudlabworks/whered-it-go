# Hackathon log

- **Project:** Where'd It Go
- **Event:** Build Break
- **What it does:** A shared household memory for where things are and who borrowed them, where questions may guess but changes only apply to a clear match or after a person confirms.
- **Live app:** https://cloudlabworks.github.io/whered-it-go/
- **Repo:** https://github.com/cloudlabworks/whered-it-go
- **Frontend:** GitHub Pages, built by GitHub Actions (`.github/workflows/pages.yml`)
- **Convex deployment:** https://precise-quail-785.convex.cloud
- **Components:** `@photon-ai/convex` (Photon iMessage webhook, inbound queue and outbox)
- **Partner stack:** convex, workos, photon
- **Convex features:** schema, tables, indexes, queries, mutations, actions, internal functions, HTTP actions, components, realtime queries, auth, environment variables
- **Auth:** WorkOS
- **AI models:** none
- **Started:** 2026-12-23T20:23:07Z
- **Last updated:** 2026-12-23T23:55:43Z

## Partner evidence

- **Convex:** schema with an append-only journal, write-gated mutations, live proposal and item queries (`convex/schema.ts`, `convex/memory.ts`, `src/App.tsx`)
- **WorkOS:** AuthKit sign-in, with the Convex backend checking WorkOS-issued tokens (`convex/auth.config.ts`, `convex/convex.config.ts`, `src/main.tsx`, `package.json`)
- **Photon:** iMessage agent that runs inside Convex. Photon's official Convex component receives signed webhooks and sends replies, and a member's texts act on the household memory with that member's role (`convex/convex.config.ts`, `convex/photon.ts`, `convex/http.ts`, `convex/agent.ts`, `convex/textAgent.ts`, `convex/lib/photonFilter.ts`, `package.json`)

## Log

### 2026-12-23
Created the app from the Convex React + Vite starter (`npm create convex@latest`, template `react-vite`). It ships a `numbers` table, a query to list recent numbers, a mutation to add one, and an action that calls both; the client reads them live with `useQuery` and writes with `useMutation`. Convex features: schema, tables, queries, mutations, actions, realtime queries (`convex/schema.ts`, `convex/myFunctions.ts`, `src/App.tsx`). No Git history yet, so this date comes from file modification times, which are weaker evidence.

### 2026-12-23
Replaced the starter with the household memory. Saving, lending and returning only touch an item whose own name matches; a word in notes or place is never enough, and an unclear match becomes a proposal card that waits for a person to pick the item. Every change writes an append-only journal entry, so undo adds a reversing entry instead of deleting anything, and each item shows its history. Answers report how old the saved place is, and "nothing saved" is a real answer. 11 tests cover the lend-a-book-hit-the-presents bug, proposals, undo and overdue loans (`convex/schema.ts`, `convex/memory.ts`, `convex/lib/match.ts`, `convex/memory.test.ts`, `src/App.tsx`). Convex features: schema, indexes, queries, mutations, realtime queries. Concept inspired by a dev.to post about a household memory skill; code written from scratch. Timestamps come from file modification times.

### 2026-12-23 - working tree
Added household sign-in with WorkOS AuthKit. The client wraps Convex in `ConvexProviderWithAuthKit`, and the backend accepts only tokens that WorkOS issued for this app's client ID, which it reads from a typed environment variable. Every query and mutation now requires a signed-in member. The first person to join is an adult and later joins start as kids. Surprise items are hidden from kids in answers, lists, history and proposal cards. Undo only reverses the caller's own changes, and only adults can change roles. A real sign-in round trip on the dev deployment created one adult member from a WorkOS token. 15 tests pass, including signed-out rejection, kid visibility and role changes (`convex/auth.config.ts`, `convex/convex.config.ts`, `convex/members.ts`, `convex/memory.ts`, `convex/memory.test.ts`, `src/main.tsx`, `src/App.tsx`). Convex features: auth, environment variables, indexes, queries, mutations.

Added an iMessage agent on Photon 2.0. It listens on Photon's event stream with `@photon-ai/api` and `socket.io-client`, and a filter drops every event before its text is read unless it comes from an allowed person, in a direct chat, to this agent's line. Agent senders are refused so it cannot answer itself, and logs mask phone numbers. The stream cursor is saved only after a message is handled. A real test message from a phone got a reply that Photon reported delivered. For now the reply echoes the text; answering from the household memory comes next. 6 filter tests pass, 21 in total (`agent/imessage.ts`, `agent/filter.ts`, `agent/filter.test.ts`, `package.json`).

Moved the iMessage agent into Convex and connected it to the household memory. Photon's official Convex component (`@photon-ai/convex`) now receives Photon's signed webhooks on a Convex HTTP route, rejects unsigned or forged deliveries, stores each message, and calls an internal action once per turn. That action runs the same sender filter before reading any text, then an internal mutation answers as the household member whose phone number is linked. Texts call the same core functions as the web app, so a question gets the saved place and its age, and a clear change applies and is journaled under that member's name. An unclear change gets a numbered list and waits for a reply of 1-9 or "no". "undo" and "overdue" work by text too, and kids never hear about surprise items. A number that is not linked learns nothing about the house. A question such as "what is in the garage" never parses as a change. Members link their own number in the web app. The Node event-stream worker is retired, so each message gets one reply. A real text asking where the passport was got an answer from the dev deployment. 32 tests pass, including the parser, the filter and the text path (`convex/convex.config.ts`, `convex/photon.ts`, `convex/http.ts`, `convex/agent.ts`, `convex/textAgent.ts`, `convex/textAgent.test.ts`, `convex/lib/textCommand.ts`, `convex/lib/photonFilter.ts`, `convex/members.ts`, `convex/memory.ts`, `convex/schema.ts`, `src/App.tsx`). Convex features: components, HTTP actions, actions, internal functions, indexes, environment variables.

### 2026-12-23 - 313c3af, 4b559bf, working tree
Published the app. The repo is public on GitHub, and a GitHub Actions workflow runs the tests, builds the web app against the production Convex deployment and publishes it to GitHub Pages (`.github/workflows/pages.yml`, `vite.config.ts`). The backend is deployed to Convex production with its own WorkOS client setting, sign-in redirect and allowed origin, and its own Photon webhook, signing secret and sender allowlist. Unsigned and forged webhook deliveries to production are rejected. The development webhook is switched off, so each text gets one reply. Production holds only the made-up demo household. Convex features: environment variables, HTTP actions, components.

### 2026-12-23 - af6e2cd, submission
- Added a CloudLab Works share-preview image (`public/og-clw.png`, 1200x630) and favicon; live page serves the og/twitter tags and the image returns 200.
- Gallery card image made (1600x900 PNG, kept out of the repo).
- Production household joined by the builder as the adult, phone linked for texting.
- Submitted to Build Break week 2; status: in review. No demo video.
