import Anthropic from "@anthropic-ai/sdk";

export type Llm = (o: { system: string; user: string; maxTokens?: number }) => Promise<string>;

export function anthropicLlm(): Llm {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set");
  const client = new Anthropic({ apiKey: key });
  const model = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
  return async ({ system, user, maxTokens = 4000 }) => {
    const r = await client.messages.create({ model, max_tokens: maxTokens, system, messages: [{ role: "user", content: user }] });
    return r.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  };
}

/** Ask for JSON; tolerate prose or code fences around it. */
export function parseJson<T = unknown>(s: string): T {
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  const a2 = s.indexOf("["), b2 = s.lastIndexOf("]");
  const useArr = a2 !== -1 && (a === -1 || a2 < a);
  const slice = useArr ? s.slice(a2, b2 + 1) : s.slice(a, b + 1);
  return JSON.parse(slice);
}

export async function askJson<T>(llm: Llm, system: string, user: string, maxTokens?: number): Promise<T> {
  try { return parseJson<T>(await llm({ system, user, maxTokens })); }
  catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    return parseJson<T>(await llm({ system, user: user + "\n\nYour previous reply was not valid JSON. Reply with JSON only.", maxTokens }));
  }
}
