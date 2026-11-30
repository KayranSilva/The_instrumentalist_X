// Assistente do SAC (rota POST /chat do backend, mesma do chat-widget do site).
// A conversa fica só na memória da tela: nada é salvo.
import { api } from "./api";

export const MAX_CHARS = 600;
export const MAX_HISTORY = 4;
export const SUGGESTIONS = [
  "Como ganho XP na plataforma?",
  "Como troco meu instrumento principal?",
  "Como funciona a prática com microfone?",
  "O que é uma escala maior?",
];

export type Source = { id: string; titulo: string; autor: string; pagina?: number; secao?: string };
export type ChatReply = {
  kind: "resposta" | "nao_encontrado" | "crise" | "recusa";
  answer: string;
  sources: Source[];
  remaining: number | null;
};
export type Turn = { role: "user" | "assistant"; content: string };

export async function ask(question: string, history: Turn[]): Promise<ChatReply> {
  return api<ChatReply>("/chat", { method: "POST", json: { question, history: history.slice(-MAX_HISTORY) } });
}

export function sourceLabel(source: Source): string {
  const where = source.pagina ? `, p. ${source.pagina}` : source.secao ? ` — seção “${source.secao}”` : "";
  const author = source.autor ? ` (${source.autor})` : "";
  return `${source.id} ${source.titulo}${author}${where}`;
}
