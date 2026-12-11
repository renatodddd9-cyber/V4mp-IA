import { z } from "zod";

const env = process.env;
const base = (env.LLM_BASE_URL || "").replace(/\/$/, "");
const modelsPath = env.LLM_MODELS_PATH || "/v1/models";
const chatPath = env.LLM_CHAT_PATH || "/v1/chat/completions";
const headers = () => ({
  "Content-Type": "application/json",
  ...(env.LLM_API_KEY ? { Authorization: `Bearer ${env.LLM_API_KEY}` } : {})
});

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export async function listModels() {
  if (!base) throw new Error("LLM_BASE_URL não configurada.");
  const response = await fetch(`${base}${modelsPath}`, { headers: headers(), signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error(`Falha ao listar modelos (${response.status}).`);
  const body: any = await response.json();
  const rows = Array.isArray(body) ? body : body.data;
  if (!Array.isArray(rows)) throw new Error("Resposta de modelos incompatível: esperado um array ou { data: [] }.");
  return rows.map((m: any) => ({
    id: String(m.id ?? m.name ?? ""),
    name: String(m.name ?? m.id ?? "Modelo"),
    owned_by: m.owned_by ? String(m.owned_by) : undefined
  })).filter((m: any) => m.id);
}

export async function streamChat(model: string, messages: ChatMessage[], signal: AbortSignal) {
  if (!base) throw new Error("LLM_BASE_URL não configurada.");
  const schema = z.object({ model: z.string().min(1), messages: z.array(z.object({
    role: z.enum(["system", "user", "assistant"]), content: z.string()
  })).min(1) });
  const input = schema.parse({ model, messages });
  const response = await fetch(`${base}${chatPath}`, {
    method: "POST", headers: { ...headers(), Accept: "text/event-stream" },
    body: JSON.stringify({ ...input, stream: true }), signal
  });
  if (!response.ok || !response.body) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Provedor de IA respondeu ${response.status}: ${detail.slice(0, 300)}`);
  }
  return response.body;
}
