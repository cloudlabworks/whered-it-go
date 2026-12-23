import { useState } from "react";
import { Authenticated, AuthLoading, Unauthenticated, useMutation, useQuery } from "convex/react";
import { useAuth } from "@workos-inc/authkit-react";
import { api } from "../convex/_generated/api";
import { Id } from "../convex/_generated/dataModel";

function age(days: number | null) {
  if (days === null) return "no date";
  if (days === 0) return "today";
  if (days === 1) return "1 day ago";
  return `${days} days ago`;
}

export default function App() {
  return (
    <main className="mx-auto max-w-3xl p-6 flex flex-col gap-8">
      <header>
        <h1 className="text-3xl font-bold">Where'd It Go</h1>
        <p className="text-slate-500">
          A shared household memory. A question may guess. A change may not.
        </p>
      </header>
      <AuthLoading>Checking sign-in...</AuthLoading>
      <Unauthenticated>
        <SignIn />
      </Unauthenticated>
      <Authenticated>
        <Household />
      </Authenticated>
    </main>
  );
}

function SignIn() {
  const { signIn } = useAuth();
  return (
    <button className="bg-slate-800 text-white rounded px-4 py-2 self-start" onClick={() => void signIn()}>
      Sign in
    </button>
  );
}

function Household() {
  const me = useQuery(api.members.me);
  const join = useMutation(api.members.join);
  const { signOut } = useAuth();
  if (me === undefined) return <p>Loading...</p>;
  if (!me.signedIn) return <SignIn />;
  if (!me.member) {
    return (
      <button className="bg-slate-800 text-white rounded px-4 py-2 self-start" onClick={() => void join({})}>
        Join this household
      </button>
    );
  }
  const isAdult = me.member.role === "adult";
  return (
    <>
      <div className="flex gap-3 items-center text-sm text-slate-600">
        Signed in as {me.member.name} ({me.member.role})
        <button className="underline" onClick={() => signOut()}>
          Sign out
        </button>
      </div>
      <TextMe phone={me.member.phone ?? null} />
      <Proposals />
      <Ask />
      <Tell isAdult={isAdult} />
      <Items />
      {isAdult && <Members />}
    </>
  );
}

function TextMe({ phone }: { phone: string | null }) {
  const linkPhone = useMutation(api.members.linkPhone);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = async (value: string) => {
    setError(null);
    try {
      await linkPhone({ phone: value });
      setDraft("");
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^.*Uncaught Error: /, "").split("\n")[0] : "Could not save.");
    }
  };
  return (
    <section className="flex flex-col gap-2 text-sm">
      <h2 className="text-xl font-semibold">Text the house</h2>
      {phone ? (
        <div className="flex gap-3 items-center">
          Texts from {phone} act as you, over iMessage.
          <button className="underline" onClick={() => void submit("")}>
            Unlink
          </button>
        </div>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(draft);
          }}
        >
          <input
            className="border rounded px-2 py-1"
            placeholder="Your mobile number"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button className="bg-slate-800 text-white rounded px-3" disabled={!draft.trim()}>
            Link
          </button>
        </form>
      )}
      {error && <p className="text-red-600">{error}</p>}
    </section>
  );
}

function Members() {
  const members = useQuery(api.members.list);
  const setRole = useMutation(api.members.setRole);
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xl font-semibold">Household</h2>
      {members?.map((m) => (
        <div key={m._id} className="flex gap-3 items-center">
          <span>
            {m.name}
            {m.isMe ? " (you)" : ""}
          </span>
          <button
            className="border rounded px-2 text-sm"
            onClick={() => void setRole({ memberId: m._id, role: m.role === "adult" ? "kid" : "adult" })}
          >
            {m.role}: switch to {m.role === "adult" ? "kid" : "adult"}
          </button>
        </div>
      ))}
    </section>
  );
}

function Ask() {
  const [q, setQ] = useState("");
  const result = useQuery(api.memory.find, q.trim() ? { q } : "skip");
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xl font-semibold">Ask</h2>
      <input
        className="border rounded p-2"
        placeholder="Where's the passport?  Who has the drill?"
        value={q}
        onChange={(e) => setQ(e.target.value.replace(/^(where('s| is| are)|who has)\s+/i, ""))}
      />
      {result && !result.found && <p>Nothing saved for that. Tell it where you put it when you find it.</p>}
      {result?.found &&
        result.hits.map((h) => (
          <div key={h.id} className="border rounded p-3">
            <b>{h.name}</b>
            {h.unsure && <span className="ml-2 text-amber-600 text-sm">not sure this is the one</span>}
            <div>
              {h.lentTo
                ? `With ${h.lentTo.person}${h.overdueDays > 0 ? `, ${h.overdueDays} days overdue` : ""}`
                : h.place
                  ? `${h.place}${h.room ? ` (${h.room})` : ""}, as of ${age(h.placeAgeDays)}`
                  : "No place saved"}
            </div>
          </div>
        ))}
    </section>
  );
}

function Tell({ isAdult }: { isAdult: boolean }) {
  const save = useMutation(api.memory.save);
  const lend = useMutation(api.memory.lend);
  const giveBack = useMutation(api.memory.returnItem);
  const undo = useMutation(api.memory.undo);
  const [name, setName] = useState("");
  const [place, setPlace] = useState("");
  const [to, setTo] = useState("");
  const [days, setDays] = useState("");
  const [msg, setMsg] = useState("");
  const [surprise, setSurprise] = useState(false);

  const run = async (p: Promise<{ message?: string; ok: boolean; undid?: string; item?: string }>) => {
    const r = await p;
    setMsg(r.message ?? (r.ok ? `Undid the last ${r.undid} on ${r.item}.` : "Done."));
  };

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xl font-semibold">Tell</h2>
      <input className="border rounded p-2" placeholder="Thing (passport)" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="flex gap-2">
        <input className="border rounded p-2 flex-1" placeholder="Place (blue file, top shelf)" value={place} onChange={(e) => setPlace(e.target.value)} />
        <button className="bg-slate-800 text-white rounded px-3" disabled={!name || !place} onClick={() => void run(save({ name, place, surprise: isAdult && surprise }))}>
          Put it here
        </button>
      </div>
      {isAdult && (
        <label className="text-sm flex gap-2 items-center">
          <input type="checkbox" checked={surprise} onChange={(e) => setSurprise(e.target.checked)} />
          Surprise: hide from kids (applies to new items)
        </label>
      )}
      <div className="flex gap-2">
        <input className="border rounded p-2 flex-1" placeholder="Lent to (Ravi)" value={to} onChange={(e) => setTo(e.target.value)} />
        <input className="border rounded p-2 w-24" placeholder="days" value={days} onChange={(e) => setDays(e.target.value)} />
        <button
          className="bg-slate-800 text-white rounded px-3"
          disabled={!name || !to}
          onClick={() => void run(lend({ name, to, days: days ? Number(days) : undefined }))}
        >
          Lend
        </button>
        <button className="border rounded px-3" disabled={!name} onClick={() => void run(giveBack({ name }))}>
          Returned
        </button>
      </div>
      <div className="flex gap-2 items-center">
        <button className="border rounded px-3 py-1" onClick={() => void run(undo({}))}>
          Undo last change
        </button>
        {msg && <span className="text-sm">{msg}</span>}
      </div>
    </section>
  );
}

function Proposals() {
  const pending = useQuery(api.memory.pendingProposals);
  const confirm = useMutation(api.memory.confirmProposal);
  const reject = useMutation(api.memory.rejectProposal);
  if (!pending || pending.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xl font-semibold">Needs a yes</h2>
      {pending.map((p) => (
        <div key={p._id} className="border-2 border-amber-500 rounded p-3 flex flex-col gap-2">
          <div>
            "{p.query}" could mean more than one thing. Request: <i>{p.request}</i>. Nothing changed yet.
          </div>
          <div className="flex gap-2 flex-wrap">
            {p.candidateItems.map((c) => (
              <button
                key={c._id}
                className="bg-amber-500 text-white rounded px-3 py-1"
                onClick={() => void confirm({ proposalId: p._id, itemId: c._id })}
              >
                {c.name}
              </button>
            ))}
            <button className="border rounded px-3 py-1" onClick={() => void reject({ proposalId: p._id })}>
              Neither
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

function Items() {
  const items = useQuery(api.memory.list);
  const [open, setOpen] = useState<Id<"items"> | null>(null);
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xl font-semibold">Everything saved</h2>
      {items?.length === 0 && <p>Nothing yet.</p>}
      {items?.map((i) => (
        <div key={i._id} className="border rounded p-2">
          <button className="text-left w-full" onClick={() => setOpen(open === i._id ? null : i._id)}>
            <b>{i.name}</b>
            {i.surprise && <span className="ml-2 text-pink-600 text-sm">surprise</span>}
            <span className="ml-2 text-slate-500">
              {i.lentTo ? `with ${i.lentTo.person}` : (i.place ?? "no place")}
            </span>
          </button>
          {open === i._id && <History itemId={i._id} />}
        </div>
      ))}
    </section>
  );
}

function History({ itemId }: { itemId: Id<"items"> }) {
  const entries = useQuery(api.memory.history, { itemId });
  return (
    <ol className="mt-2 text-sm text-slate-600 list-disc pl-5">
      {entries?.map((e) => (
        <li key={e._id}>
          {new Date(e._creationTime).toLocaleString()}: {e.kind}
          {e.after.lentTo ? ` (with ${e.after.lentTo.person})` : e.after.place ? ` (${e.after.place})` : ""} by {e.actorName ?? e.actor}
        </li>
      ))}
    </ol>
  );
}
