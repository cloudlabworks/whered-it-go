// Turns one text message into one household-memory command, without a model.
// Rule: anything that is not clearly a change is read as a question.
// A question may guess; a change goes through the same write gate as the web app.

export type TextCommand =
  | { kind: "help" }
  | { kind: "undo" }
  | { kind: "overdue" }
  | { kind: "confirm"; choice: number }
  | { kind: "reject" }
  | { kind: "find"; query: string }
  | { kind: "save"; name: string; place: string }
  | { kind: "lend"; name: string; to: string; days?: number }
  | { kind: "return"; name: string };

const ARTICLE = String.raw`(?:(?:the|my|our|a|an)\s+)?`;
const PREP = String.raw`(in|on|at|under|behind|by|inside|next to|on top of)`;

function clean(s: string): string {
  return s.trim().replace(/\s+/g, " ").replace(/[.!?]+$/, "").trim();
}

// "in the garage" is stored as "the garage"; other prepositions stay ("under the bed").
function placeOf(prep: string, rest: string): string {
  const p = prep.toLowerCase();
  return p === "in" || p === "inside" ? rest : `${p} ${rest}`;
}

export function parseText(raw: string): TextCommand {
  const text = clean(raw.normalize("NFKC").replace(/[‘’]/g, "'"));
  const lower = text.toLowerCase();
  if (lower === "" || lower === "help" || lower === "hi" || lower === "hello") return { kind: "help" };
  if (lower === "undo") return { kind: "undo" };
  if (/^(no|none|cancel|neither)$/.test(lower)) return { kind: "reject" };
  const pick = /^(?:yes\s*,?\s*)?#?([1-9])$/.exec(lower);
  if (pick) return { kind: "confirm", choice: Number(pick[1]) };
  if (/^(overdue|what'?s overdue|who has (?:my|our) stuff|what'?s lent out)$/.test(lower)) {
    return { kind: "overdue" };
  }

  // A question never changes anything: "what is in the garage?" must not save an item called "what".
  const ask = new RegExp(
    String.raw`^(?:where(?:'s|s| is| are| did (?:i|we) (?:put|leave))|have you seen|do we have)\s+${ARTICLE}(.+?)(?:\s+(?:go|now))?$`,
    "i",
  ).exec(text);
  if (ask) return { kind: "find", query: ask[1] };
  const asksQuestion =
    /\?\s*$/.test(raw) || /^(what|which|who|when|why|how|where|is|are|do|does|did|can|could|have|has)\b/.test(lower);
  if (asksQuestion) return { kind: "find", query: text };

  let m: RegExpExecArray | null;

  m = new RegExp(
    String.raw`^(?:i\s+)?(?:lent|lend|loaned|gave)\s+${ARTICLE}(.+?)\s+to\s+(.+?)(?:\s+for\s+(\d{1,3})\s+days?)?$`,
    "i",
  ).exec(text);
  if (m) {
    const days = m[3] ? Number(m[3]) : undefined;
    return { kind: "lend", name: m[1], to: m[2], ...(days ? { days } : {}) };
  }

  m = new RegExp(String.raw`^${ARTICLE}(.+?)\s+(?:is|are|came|got)\s+back(?:\s+home)?$`, "i").exec(text);
  if (m) return { kind: "return", name: m[1] };
  m = new RegExp(String.raw`^(?:i\s+)?(?:got|returned)\s+${ARTICLE}(.+?)(?:\s+back)?$`, "i").exec(text);
  if (m) return { kind: "return", name: m[1] };

  m = new RegExp(
    String.raw`^(?:i\s+)?(?:put|left|moved|stored|keep)\s+${ARTICLE}(.+?)\s+${PREP}\s+(.+)$`,
    "i",
  ).exec(text);
  if (m) return { kind: "save", name: m[1], place: placeOf(m[2], m[3]) };
  m = new RegExp(String.raw`^${ARTICLE}(.+?)\s+(?:is|are)\s+(?:now\s+)?${PREP}\s+(.+)$`, "i").exec(text);
  if (m) return { kind: "save", name: m[1], place: placeOf(m[2], m[3]) };

  return { kind: "find", query: text };
}

export const HELP_TEXT = [
  "Where'd It Go. Try:",
  "where's the passport",
  "the drill is in the garage",
  "lent the ladder to Sam for 7 days",
  "the ladder is back",
  "overdue",
  "undo",
].join("\n");
