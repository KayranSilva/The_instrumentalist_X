// Planos, assinaturas e pagamentos (mesmas rotas e textos de FrontEnd/src/plans.ts
// e FrontEnd/src/admin-plans.ts). Tudo passa pelo backend, que fala com o
// Banco do Brasil / Mercado Pago sem expor credenciais no app.
import { api } from "./api";

export type BillingPeriod = "monthly" | "quarterly" | "semiannual" | "annual";
export type Method = "pix" | "credit_card" | "debit_card" | "free";

export type Plan = {
  id: string;
  name: string;
  description: string;
  price: number;
  billing_period: BillingPeriod;
  duration_days: number;
  features: string[];
  is_featured: boolean;
  is_active?: boolean;
  created_at?: string;
};

export type Subscription = {
  id: string;
  plan_id: string;
  plan_name_snapshot: string;
  amount_snapshot: number;
  billing_period_snapshot: string;
  duration_days_snapshot: number;
  status: string;
  start_date: string | null;
  end_date: string | null;
  created_at?: string;
  student_name?: string;
};

export type PaymentRow = {
  id: string;
  plan_name: string;
  amount: number;
  payment_method: string;
  status: string;
  created_at: string;
  student_name?: string;
};

export type Purchase = {
  payment_id: string;
  plan_id?: string;
  subscription_id?: string;
  plan_name: string;
  amount: number;
  payment_status: string;
  subscription_status: string;
  start_date: string | null;
  end_date: string | null;
  payment_method?: string;
};

export type CreatedPayment = {
  payment_id: string;
  status: string;
  method: string;
  pix_copia_e_cola?: string;
  qr_code_base64?: string;
  checkout_url?: string;
  expires_at?: string | null;
};

export type PurchaseResponse = { purchase: Purchase; payment: CreatedPayment };

export const PERIOD_UNIT: Record<string, string> = { monthly: "mês", quarterly: "trimestre", semiannual: "semestre", annual: "ano" };
export const PERIOD_LABEL: Record<string, string> = { monthly: "Mensal", quarterly: "Trimestral", semiannual: "Semestral", annual: "Anual" };
export const SUBSCRIPTION_STATUS: Record<string, string> = { active: "Ativa", pending: "Pendente", failed: "Recusada", canceled: "Cancelada", expired: "Expirada" };
export const PAYMENT_STATUS: Record<string, string> = {
  approved: "Aprovado", rejected: "Recusado", pending: "Pendente", canceled: "Cancelado",
  expired: "Expirado", refunded: "Estornado", charged_back: "Contestado",
};
export const METHOD_LABEL: Record<string, string> = {
  pix: "Pix", credit_card: "Cartão de crédito", debit_card: "Cartão de débito", account_money: "Saldo Mercado Pago", free: "Gratuito",
};
export const RESULT_TITLE: Record<string, string> = {
  approved: "Pagamento aprovado", rejected: "Pagamento recusado", pending: "Pagamento pendente", canceled: "Pagamento cancelado",
  expired: "Pagamento expirado", refunded: "Pagamento estornado", charged_back: "Pagamento contestado",
};
export const RESULT_NOTE: Record<string, string> = {
  approved: "Sua assinatura está ativa. A renovação é manual; não haverá cobrança automática.",
  rejected: "Nenhuma assinatura foi ativada. Você pode tentar novamente.",
  pending: "A assinatura será ativada somente após confirmação do provedor.",
  canceled: "Nenhuma assinatura foi ativada.",
  expired: "A cobrança expirou. Gere uma nova cobrança para tentar novamente.",
  refunded: "O provedor informou estorno do pagamento.",
  charged_back: "O provedor informou contestação do pagamento.",
};

export const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function statusTone(status: string): "ok" | "warn" | "bad" | "neutral" {
  if (status === "active" || status === "approved") return "ok";
  if (status === "pending") return "warn";
  if (status === "failed" || status === "rejected") return "bad";
  return "neutral";
}

export function formatDay(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatMoment(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function normalizePlan(plan: Plan): Plan {
  return { ...plan, price: Number(plan.price), features: Array.isArray(plan.features) ? plan.features : [] };
}

// ---------- aluno ----------

export async function listPlans(): Promise<Plan[]> {
  const data = await api<{ plans: Plan[] }>("/plans");
  return (data.plans || []).map(normalizePlan);
}

export async function mySubscriptions(): Promise<Subscription[]> {
  return (await api<{ subscriptions: Subscription[] }>("/my/subscriptions")).subscriptions || [];
}

export async function myPayments(): Promise<PaymentRow[]> {
  return (await api<{ payments: PaymentRow[] }>("/my/payments")).payments || [];
}

export async function purchase(planId: string, method: Method): Promise<PurchaseResponse> {
  return api<PurchaseResponse>("/plans/purchase", { method: "POST", json: { plan_id: planId, payment_method: method } });
}

export async function paymentStatus(paymentId: string): Promise<PurchaseResponse> {
  return api<PurchaseResponse>(`/payments/${encodeURIComponent(paymentId)}`);
}

export async function cancelSubscription(subscriptionId: string): Promise<void> {
  await api("/my/subscriptions/cancel", { method: "POST", json: { subscription_id: subscriptionId } });
}

// ---------- administrador ----------

export type PlanInput = {
  name: string;
  description: string;
  price: string;
  billing_period: BillingPeriod;
  duration_days: string;
  features: string;
  is_active: boolean;
  is_featured: boolean;
};

export async function adminListPlans(): Promise<Plan[]> {
  return ((await api<{ plans: Plan[] }>("/admin/plans")).plans || []).map(normalizePlan);
}

export async function adminSavePlan(input: PlanInput, editingId?: string): Promise<string> {
  const payload = {
    name: input.name.trim(),
    description: input.description.trim(),
    price: input.price.trim().replace(",", "."),
    billing_period: input.billing_period,
    duration_days: input.duration_days.trim(),
    features: input.features.split("\n").map((item) => item.trim()).filter(Boolean),
    is_active: input.is_active,
    is_featured: input.is_featured,
  };
  const path = editingId ? `/admin/plans/${encodeURIComponent(editingId)}` : "/admin/plans";
  const result = await api<{ message: string }>(path, { method: editingId ? "PATCH" : "POST", json: payload });
  return result.message || "Plano salvo.";
}

export async function adminTogglePlan(plan: Plan): Promise<void> {
  await api(`/admin/plans/${encodeURIComponent(plan.id)}`, { method: "PATCH", json: { is_active: !plan.is_active } });
}

export async function adminSubscriptions(): Promise<Subscription[]> {
  return (await api<{ subscriptions: Subscription[] }>("/admin/subscriptions")).subscriptions || [];
}

export async function adminPayments(): Promise<PaymentRow[]> {
  return (await api<{ payments: PaymentRow[] }>("/admin/payments")).payments || [];
}
