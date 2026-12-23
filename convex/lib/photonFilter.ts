// Decides whether a Photon message may reach the household memory at all.
// Inbound content is untrusted: nothing reads the text until every structural
// check (project, channel, sender, recipient, space) has passed.

export type FilterConfig = {
  projectId: string;
  agentHandle: string;
  allowedSenders: string[];
};

export type AllowedText = {
  messageId: string;
  senderHandle: string;
  text: string;
};

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj | null {
  return typeof value === "object" && value !== null ? (value as Obj) : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function sameHandle(a: string, b: string): boolean {
  return a.includes("@") ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** Parses a comma-separated allowlist. Empty or missing means nobody is allowed. */
export function parseAllowlist(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** `message` is a Photon Message: the event's `data.object`. */
export function pickAllowedText(message: unknown, cfg: FilterConfig): AllowedText | null {
  if (!cfg.projectId || !cfg.agentHandle || cfg.allowedSenders.length === 0) return null;
  const m = obj(message);
  if (!m || m.projectId !== cfg.projectId) return null;
  if (m.platform !== "imessage" || m.status !== "received") return null;
  if (m.deletedAt) return null;

  const sentBy = obj(m.sentBy);
  const receivedBy = obj(m.receivedBy);
  const space = obj(m.space);
  if (!sentBy || !receivedBy || !space) return null;
  if (sentBy.kind !== "human" || receivedBy.kind !== "agent") return null;
  if (sentBy.id === receivedBy.id) return null;
  if (space.kind !== "direct") return null;

  const senderHandle = str(sentBy.handle);
  const agentHandle = str(receivedBy.handle);
  if (!senderHandle || !agentHandle) return null;
  if (!sameHandle(agentHandle, cfg.agentHandle)) return null;
  if (!cfg.allowedSenders.some((h) => sameHandle(h, senderHandle))) return null;

  const content = obj(m.content);
  if (!content || content.type !== "text") return null;
  const text = str(content.text);
  const messageId = str(m.id);
  if (!text || !text.trim() || !messageId) return null;
  return { messageId, senderHandle, text: text.slice(0, 500) };
}

/** US numbers typed as 10 digits get +1; anything else must already be E.164. */
export function normalizePhone(input: string): string | null {
  const digits = input.replace(/[^\d+]/g, "");
  if (/^\d{10}$/.test(digits)) return `+1${digits}`;
  if (/^1\d{10}$/.test(digits)) return `+${digits}`;
  if (/^\+[1-9]\d{7,14}$/.test(digits)) return digits;
  return null;
}

/** Logs show where a message came from without the full number. */
export function maskHandle(handle: string): string {
  if (handle.includes("@")) return "email";
  return handle.length > 4 ? `***${handle.slice(-4)}` : "***";
}
