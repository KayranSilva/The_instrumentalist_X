import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { colors, radius } from "@/theme";

type Plan = { id: string; name: string; description: string; price: number; billing_period: string; duration_days: number; features: string[] };
type Method = "pix" | "credit_card" | "debit_card";
type Payment = { payment_id: string; status: string; method: string; pix_copia_e_cola?: string; qr_code_base64?: string; checkout_url?: string; expires_at?: string | null };
type Purchase = { payment_id: string; plan_name: string; amount: number; payment_status: string; subscription_status: string };
type ApiReply = { success?: boolean; message?: string; plans?: Plan[]; payment?: Payment; purchase?: Purchase };

const API_URL = (process.env.EXPO_PUBLIC_API_URL || "").replace(/\/$/, "");
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export default function PaymentsScreen() {
  const { session, loading: authLoading } = useAuth();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [planId, setPlanId] = useState("");
  const [method, setMethod] = useState<Method>("pix");
  const [payment, setPayment] = useState<Payment | null>(null);
  const [purchase, setPurchase] = useState<Purchase | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const selectedPlan = useMemo(() => plans.find((plan) => plan.id === planId) || plans[0], [plans, planId]);

  const request = useCallback(async (path: string, options: RequestInit = {}): Promise<ApiReply> => {
    if (!API_URL) throw new Error("Configure EXPO_PUBLIC_API_URL no arquivo mobile/.env.");
    if (!session?.access_token) throw new Error("Faça login novamente para continuar.");
    const response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
        ...(options.headers || {}),
      },
    });
    const data = await response.json() as ApiReply;
    if (!response.ok || data.success === false) throw new Error(data.message || "Não foi possível concluir a operação.");
    return data;
  }, [session?.access_token]);

  const loadPlans = useCallback(async () => {
    setError("");
    try {
      const result = await request("/plans");
      setPlans(result.plans || []);
      if (!planId && result.plans?.length) setPlanId(result.plans[0].id);
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível carregar os planos."); }
  }, [planId, request]);

  useEffect(() => { if (session?.access_token) void loadPlans(); }, [session?.access_token]);

  const checkStatus = useCallback(async (paymentId: string, quiet = false) => {
    try {
      const result = await request(`/payments/${encodeURIComponent(paymentId)}`);
      setPayment(result.payment || null);
      setPurchase(result.purchase || null);
      if (result.purchase?.payment_status !== "pending") {
        setMessage(result.purchase?.payment_status === "approved" ? "Pagamento confirmado. Sua assinatura está ativa." : `Situação do pagamento: ${result.purchase?.payment_status || "indisponível"}.`);
      } else if (!quiet) setMessage("Pagamento ainda pendente. Continuaremos consultando o provedor.");
    } catch (e) { if (!quiet) setError(e instanceof Error ? e.message : "Não foi possível consultar o pagamento."); }
  }, [request]);

  useEffect(() => {
    if (!payment?.payment_id || payment.status !== "pending") return;
    const timer = setInterval(() => { void checkStatus(payment.payment_id, true); }, 5000);
    return () => clearInterval(timer);
  }, [payment?.payment_id, payment?.status, checkStatus]);

  const startPayment = async () => {
    if (!selectedPlan) { setError("Nenhum plano está disponível."); return; }
    setBusy(true); setError(""); setMessage(""); setPayment(null); setPurchase(null);
    try {
      const paymentMethod = Number(selectedPlan.price) === 0 ? "free" : method;
      const result = await request("/plans/purchase", {
        method: "POST",
        body: JSON.stringify({ plan_id: selectedPlan.id, payment_method: paymentMethod }),
      });
      setPayment(result.payment || null); setPurchase(result.purchase || null);
      if (paymentMethod === "free") {
        setMessage("Plano gratuito ativado.");
      } else if (method === "pix") {
        setMessage("Abra o aplicativo do seu banco, escaneie o QR Code ou copie o código Pix. A assinatura só será liberada após confirmação.");
      } else if (result.payment?.checkout_url) {
        setMessage("O checkout seguro do Mercado Pago será aberto fora do app, configurado para o cartão escolhido. Algumas opções de saldo da carteira podem continuar disponíveis por regra do provedor. Depois do pagamento, volte para esta tela e toque em Atualizar situação.");
        await Linking.openURL(result.payment.checkout_url);
      } else {
        setError("O Mercado Pago não retornou o endereço do checkout.");
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível iniciar o pagamento."); }
    finally { setBusy(false); }
  };

  const paymentLabel = payment?.status === "approved" ? "Aprovado" : payment?.status === "pending" ? "Pendente" : payment?.status || "";

  if (authLoading) return <View style={styles.center}><ActivityIndicator color={colors.violet700} /></View>;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>Planos e pagamentos</Text>
      <Text style={styles.subtitle}>Escolha um plano e pague manualmente. A renovação não é automática.</Text>

      {plans.map((plan) => (
        <Pressable key={plan.id} onPress={() => setPlanId(plan.id)} style={[styles.plan, plan.id === selectedPlan?.id && styles.planSelected]}>
          <Text style={styles.planName}>{plan.name}</Text>
          <Text style={styles.price}>{money.format(Number(plan.price))} / {plan.billing_period === "monthly" ? "mês" : plan.billing_period}</Text>
          <Text style={styles.detail}>Vigência: {plan.duration_days} dias</Text>
        </Pressable>
      ))}
      {!plans.length && !error ? <ActivityIndicator color={colors.violet700} /> : null}

      <Text style={styles.sectionTitle}>Forma de pagamento</Text>
      {(Number(selectedPlan?.price || 0) > 0 ? [
        ["pix", "Pix — Banco do Brasil"],
        ["credit_card", "Cartão de crédito — Mercado Pago"],
        ["debit_card", "Cartão de débito — Mercado Pago"],
      ] as [Method, string][] : []).map(([value, label]) => (
        <Pressable key={value} onPress={() => setMethod(value)} style={styles.option} accessibilityRole="radio" accessibilityState={{ selected: method === value }}>
          <View style={[styles.radio, method === value && styles.radioOn]} />
          <Text style={styles.optionText}>{label}</Text>
        </Pressable>
      ))}

      <Pressable disabled={busy || !selectedPlan} onPress={() => void startPayment()} style={[styles.button, (busy || !selectedPlan) && styles.disabled]}>
        {busy ? <ActivityIndicator color={colors.white} /> : <Text style={styles.buttonText}>{selectedPlan ? `Continuar · ${money.format(Number(selectedPlan.price))}` : "Nenhum plano disponível"}</Text>}
      </Pressable>

      {payment?.pix_copia_e_cola ? (
        <View style={styles.paymentBox}>
          <Text style={styles.sectionTitle}>Pague com Pix</Text>
          {payment.qr_code_base64 ? <Image source={{ uri: `data:image/png;base64,${payment.qr_code_base64}` }} style={styles.qr} resizeMode="contain" /> : null}
          <Text style={styles.hint}>Código Pix copia e cola (toque e segure para copiar):</Text>
          <Text selectable style={styles.code}>{payment.pix_copia_e_cola}</Text>
          {payment.expires_at ? <Text style={styles.hint}>Expira em {new Date(payment.expires_at).toLocaleString("pt-BR")}</Text> : null}
          <Pressable onPress={() => void checkStatus(payment.payment_id)} style={styles.secondaryButton}><Text style={styles.secondaryText}>Já paguei — atualizar situação</Text></Pressable>
        </View>
      ) : null}

      {payment?.checkout_url ? (
        <View style={styles.paymentBox}>
          <Text style={styles.hint}>Checkout Mercado Pago. Se você voltou do navegador, toque abaixo para conferir a confirmação.</Text>
          <Pressable onPress={() => void checkStatus(payment.payment_id)} style={styles.secondaryButton}><Text style={styles.secondaryText}>Atualizar situação</Text></Pressable>
          <Pressable onPress={() => void Linking.openURL(payment.checkout_url!)} style={styles.secondaryButton}><Text style={styles.secondaryText}>Abrir checkout novamente</Text></Pressable>
        </View>
      ) : null}

      {paymentLabel ? <Text style={styles.status}>Status: {paymentLabel}{purchase?.plan_name ? ` · ${purchase.plan_name}` : ""}</Text> : null}
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 18, gap: 12, paddingBottom: 40 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  title: { color: colors.violet900, fontSize: 24, fontWeight: "800" },
  subtitle: { color: colors.inkSoft, lineHeight: 20, marginBottom: 6 },
  plan: { backgroundColor: colors.white, borderColor: colors.lavender100, borderWidth: 1, borderRadius: radius.md, padding: 16, gap: 5 },
  planSelected: { borderColor: colors.violet500, borderWidth: 2 },
  planName: { color: colors.violet900, fontWeight: "800", fontSize: 17 },
  price: { color: colors.ink, fontSize: 16, fontWeight: "700" },
  detail: { color: colors.inkSoft, fontSize: 13 },
  sectionTitle: { color: colors.violet900, fontSize: 16, fontWeight: "800", marginTop: 10 },
  option: { flexDirection: "row", alignItems: "center", gap: 11, backgroundColor: colors.white, borderRadius: radius.sm, padding: 14 },
  radio: { width: 19, height: 19, borderRadius: 10, borderWidth: 2, borderColor: colors.inkSoft },
  radioOn: { borderColor: colors.violet700, backgroundColor: colors.violet500 },
  optionText: { color: colors.ink, fontWeight: "600", flex: 1 },
  button: { backgroundColor: colors.violet700, borderRadius: radius.sm, padding: 15, alignItems: "center", marginTop: 8 },
  buttonText: { color: colors.white, fontWeight: "800" },
  disabled: { opacity: 0.55 },
  paymentBox: { backgroundColor: colors.white, borderRadius: radius.md, padding: 16, gap: 10, marginTop: 10 },
  qr: { width: 220, height: 220, alignSelf: "center" },
  hint: { color: colors.inkSoft, lineHeight: 19 },
  code: { color: colors.ink, backgroundColor: colors.lavender050, padding: 12, borderRadius: radius.sm, fontSize: 12 },
  secondaryButton: { borderColor: colors.violet500, borderWidth: 1, borderRadius: radius.sm, padding: 12, alignItems: "center" },
  secondaryText: { color: colors.violet700, fontWeight: "700" },
  status: { color: colors.ink, fontWeight: "700", marginTop: 8 },
  message: { color: colors.inkSoft, lineHeight: 20 },
  error: { color: colors.danger, lineHeight: 20 },
});
