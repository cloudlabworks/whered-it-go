# Where'd It Go

A shared household memory for where things are and who borrowed them. A question may guess. A change may not.

**Live app:** https://cloudlabworks.github.io/whered-it-go/ (a made-up demo household)

Built for Build Break 2026 on Convex, WorkOS AuthKit and Photon. The build log, with the evidence for each step, is in [hackathon.md](hackathon.md).

## How it behaves

- **Changes need a clear match.** Saving, lending or returning something only changes an item whose own name matches. A word in the notes or the place is never enough.
- **Unclear changes wait for a person.** An unclear match becomes a proposal card, and nothing changes until someone picks the right item.
- **Nothing is deleted.** Every change is written to an append-only journal. Undo adds a reversing entry, and each item shows its history.
- **Answers say how old they are.** A question gets the saved place and when it was saved. "Nothing saved" is a real answer.
- **Members and roles.** Everyone signs in. The first member is an adult and later members start as kids. Kids never see surprise items. Only adults change roles, and undo only reverses your own changes.

## Texting it

Members can link their phone number in the web app and text the household over iMessage. Texts use the same rules as the web app: a question gets the saved place, a clear change is applied and journaled under that member's name, and an unclear change gets a numbered list and waits for a reply of 1-9 or "no". "undo" and "overdue" also work by text.

Photon's Convex component receives the messages as signed webhooks. Unsigned or forged deliveries are rejected. A sender filter runs before any text is read, and a number that is not linked to a member learns nothing about the house.

## Run it yourself

You need Node.js, a Convex account, a WorkOS AuthKit app and, for texting, a Photon project.

```sh
npm install
npm test
npm run dev
```

`npm run dev` starts a Convex dev deployment and the Vite web app.

Set these in the web app's environment:

- `VITE_CONVEX_URL`
- `VITE_WORKOS_CLIENT_ID`
- `VITE_WORKOS_REDIRECT_URI`

Set these on the Convex deployment (`npx convex env set NAME value`):

- `WORKOS_CLIENT_ID`
- `PHOTON_API_KEY`, `PHOTON_PROJECT_ID`, `PHOTON_WEBHOOK_SECRET` (texting only)

GitHub Actions (`.github/workflows/pages.yml`) runs the tests, builds the web app and publishes it to GitHub Pages.

## Layout

| Path | What it holds |
|---|---|
| `convex/schema.ts` | Tables, including the append-only journal |
| `convex/memory.ts`, `convex/lib/match.ts` | Questions, changes, proposals and undo |
| `convex/members.ts`, `convex/auth.config.ts` | Members, roles and WorkOS sign-in |
| `convex/photon.ts`, `convex/http.ts`, `convex/textAgent.ts`, `convex/lib/` | The iMessage path and its sender filter |
| `src/` | The React web app |

## License

[Apache License 2.0](LICENSE.txt)
