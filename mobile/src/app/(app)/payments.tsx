import * as Clipboard from "expo-clipboard";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, AppState, Image, Linking, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button, Card, Notice, StatusPill } from "@/components/ui";
import { friendlyError } from "@/lib/errors";
import {
  cancelSubscription, formatDay, formatMoment, listPlans, METHOD_LABEL, money, myPayments, mySubscriptions, PAYMENT_STATUS,
  paymentStatus, PERIOD_LABEL, PERIOD_UNIT, purchase, RESULT_NOTE, RESULT_TITLE, statusTone, SUBSCRIPTION_STATUS,
  type CreatedPayment, type Method, type PaymentRow, type Plan, type Purchase, type Subscription,
} from "@/lib/plans";
import { colors, radius } from "@/theme";

type Step = "method" | "free" | "processing" | "pix" | "card" | "result";
const CARD_TEXT: Record<"credit_card" | "debit_card", string> = {
  credit_card: "Você será levado ao checkout seguro do Mercado Pago, configurado para cartão de crédito. Algumas opções de saldo da carteira podem continuar disponíveis por regra do provedor.",
  debit_card: "Você será levado ao checkout seguro do Mercado Pago, configurado para cartão de débito. Algumas opções de saldo da carteira podem continuar disponíveis por regra do provedor.",
};

function priceLabel(plan: Plan): string {
  return plan.price === 0 ? "Grátis" : `${money.format(plan.price)} / ${PERIOD_UNIT[plan.billing_period] || "período"}`;
}

function countdown(deadline: number, now: number): string {
  const left = Math.max(0, deadline - now);
  if (!left) return "Código expirado";
  const minutes = String(Math.floor(left / 60000)).padStart(2, "0");
  const seconds = String(Math.floor((left % 60000) / 1000)).padStart(2, "0");
  return `Expira em ${minutes}:${seconds}`;
}

/** Página Planos do site: contratar, acompanhar assinaturas e histórico. */
export default function PaymentsScreen() {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [loadError, setLoadError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  // Checkout
  const [plan, setPlan] = useState<Plan | null>(null);
  const [step, setStep] = useState<Step>("method");
  const [method, setMethod] = useState<Method>("pix");
  const [payment, setPayment] = useState<CreatedPayment | null>(null);
  const [result, setResult] = useState<Purchase | null>(null);
  const [stepError, setStepError] = useState("");
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [checking, setChecking] = useState(false);

  const pendingId = useRef<string | null>(null);

  const loadAccount = useCallback(async () => {
    try {
      const [subs, pays] = await Promise.all([mySubscriptions(), myPayments()]);
      setSubscriptions(subs);
      setPayments(pays);
      setHistoryError("");
    } catch (err) {
      setHistoryError(friendlyError(err, "Não foi possível carregar suas assinaturas."));
    }
  }, []);

  const load = useCallback(async () => {
    try {
      setPlans(await listPlans());
      setLoadError("");
    } catch (err) {
      setPlans([]);
      setLoadError(friendlyError(err, "Não foi possível carregar os planos."));
    }
    await loadAccount();
  }, [loadAccount]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const check = useCallback(async (paymentId: string, quiet: boolean) => {
    if (!quiet) setChecking(true);
    try {
      const status = await paymentStatus(paymentId);
      if (status.purchase.payment_status !== "pending") {
        pendingId.current = null;
        setResult(status.purchase);
        setStep("result");
        await loadAccount();
      } else if (!quiet) {
        setStepError("O provedor ainda não confirmou o pagamento. A tela continuará verificando.");
      }
    } catch (err) {
      if (!quiet) setStepError(friendlyError(err, "Não foi possível consultar o pagamento."));
    } finally {
      if (!quiet) setChecking(false);
    }
  }, [loadAccount]);

  // Pix: confere a cada 5 s. Cartão: confere quando o app volta do navegador.
  useEffect(() => {
    if (!plan || (step !== "pix" && step !== "card") || !payment?.payment_id) return;
    const timer = setInterval(() => { void check(payment.payment_id, true); }, 5000);
    return () => clearInterval(timer);
  }, [plan, step, payment?.payment_id, check]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && pendingId.current) void check(pendingId.current, true);
    });
    return () => subscription.remove();
  }, [check]);

  useEffect(() => {
    if (step !== "pix") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [step]);

  function openCheckout(target: Plan) {
    setPlan(target);
    setMethod("pix");
    setPayment(null);
    setResult(null);
    setStepError("");
    setCopied(false);
    setStep(target.price === 0 ? "free" : "method");
  }

  function closeCheckout() {
    if (step === "processing") return;
    setPlan(null);
    load();
  }

  async function start(selected: Method) {
    if (!plan) return;
    setStepError("");
    setStep("processing");
    try {
      const response = await purchase(plan.id, selected);
      setPayment(response.payment);
      if (selected === "free") {
        setResult(response.purchase);
        setStep("result");
        await loadAccount();
        return;
      }
      pendingId.current = response.payment.payment_id;
      if (selected === "pix") {
        setCopied(false);
        setNow(Date.now());
        setStep("pix");
        return;
      }
      if (!response.payment.checkout_url) throw new Error("O Mercado Pago não retornou o endereço do checkout.");
      setStep("card");
      await Linking.openURL(response.payment.checkout_url);
    } catch (err) {
      setStep(selected === "free" ? "free" : selected === "pix" ? "method" : "card");
      setStepError(friendlyError(err, selected === "free" ? "Não foi possível ativar o plano." : "Não foi possível iniciar o pagamento."));
    }
  }

  function confirmCancel(item: Subscription) {
    const pending = item.status === "pending";
    Alert.alert(
      "Cancelar assinatura?",
      `${item.plan_name_snapshot} · ${money.format(Number(item.amount_snapshot))}\n\n${pending
        ? "A assinatura pendente será cancelada. Se o pagamento for feito depois, a confirmação do provedor ainda poderá ser recebida."
        : "A assinatura será encerrada agora e a vigência termina hoje. Não há reembolso do pagamento já feito. Suas aulas continuam liberadas."}`,
      [
        { text: "Manter assinatura", style: "cancel" },
        {
          text: "Cancelar assinatura", style: "destructive", onPress: async () => {
            try {
              await cancelSubscription(item.id);
              Alert.alert("Assinatura cancelada.");
              await loadAccount();
            } catch (err) {
              Alert.alert("Ops", friendlyError(err, "Não foi possível cancelar a assinatura."));
            }
          },
        },
      ],
    );
  }

  const hasActive = (planId: string) => subscriptions.some((item) => item.plan_id === planId && item.status === "active");
  const deadline = payment?.expires_at ? new Date(payment.expires_at).getTime() : 0;
  const pixExpired = Boolean(deadline) && now >= deadline;

  return (
    <>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.violet500}
          onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      >
        <View style={{ gap: 4 }}>
          <Text style={styles.title}>Escolha o plano ideal para você</Text>
          <Text style={styles.subtitle}>A renovação é manual: não há cobrança automática. As aulas continuam liberadas com ou sem assinatura.</Text>
        </View>

        <Text style={styles.section}>Planos disponíveis</Text>
        {plans === null ? <ActivityIndicator color={colors.violet700} /> : null}
        {loadError ? <Notice kind="error">{loadError}</Notice> : null}
        {plans && !plans.length && !loadError ? <Text style={styles.empty}>Nenhum plano disponível no momento. Volte em breve!</Text> : null}
        {plans?.map((item) => {
          const active = hasActive(item.id);
          return (
            <View key={item.id} style={[styles.plan, item.is_featured && styles.planFeatured]}>
              {item.is_featured ? <Text style={styles.ribbon}>Destaque</Text> : null}
              <Text style={styles.planName}>{item.name}</Text>
              {item.description ? <Text style={styles.text}>{item.description}</Text> : null}
              <Text style={styles.price}>{priceLabel(item)}</Text>
              <Text style={styles.meta}>Vigência de {item.duration_days} {item.duration_days === 1 ? "dia" : "dias"}</Text>
              {item.features.map((feature) => <Text key={feature} style={styles.feature}>✓ {feature}</Text>)}
              {active ? <Text style={styles.current}>Você já tem este plano ativo</Text> : null}
              <Button title={active ? "Renovar" : "Contratar"} onPress={() => openCheckout(item)} />
            </View>
          );
        })}

        <Text style={styles.section}>Minhas assinaturas</Text>
        {historyError ? <Notice kind="error">{historyError}</Notice> : null}
        {!historyError && !subscriptions.length ? <Text style={styles.empty}>Você ainda não contratou nenhum plano.</Text> : null}
        {subscriptions.map((item) => (
          <Card key={item.id}>
            <View style={styles.row}>
              <Text style={styles.rowTitle}>{item.plan_name_snapshot}</Text>
              <Text style={styles.amount}>{money.format(Number(item.amount_snapshot))}</Text>
            </View>
            <Text style={styles.meta}>
              {PERIOD_LABEL[item.billing_period_snapshot] || item.billing_period_snapshot} · {item.start_date && item.end_date
                ? `${formatDay(item.start_date)} até ${formatDay(item.end_date)}` : "Sem vigência"}
            </Text>
            <View style={styles.row}>
              <StatusPill label={SUBSCRIPTION_STATUS[item.status] || item.status} tone={statusTone(item.status)} />
              {(item.status === "active" || item.status === "pending") && (
                <Pressable onPress={() => confirmCancel(item)} accessibilityRole="button" hitSlop={6}>
                  <Text style={styles.danger}>Cancelar assinatura</Text>
                </Pressable>
              )}
            </View>
          </Card>
        ))}

        <Text style={styles.section}>Histórico de pagamentos</Text>
        {!historyError && !payments.length ? <Text style={styles.empty}>Nenhum pagamento ainda.</Text> : null}
        {payments.map((item) => (
          <Card key={item.id}>
            <View style={styles.row}>
              <Text style={styles.rowTitle}>{item.plan_name}</Text>
              <Text style={styles.amount}>{money.format(Number(item.amount))}</Text>
            </View>
            <Text style={styles.meta}>{METHOD_LABEL[item.payment_method] || item.payment_method} · {formatMoment(item.created_at)}</Text>
            <StatusPill label={PAYMENT_STATUS[item.status] || item.status} tone={statusTone(item.status)} />
          </Card>
        ))}
      </ScrollView>

      <Modal visible={Boolean(plan)} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeCheckout}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.lavender050 }}>
          {plan && (
            <ScrollView contentContainerStyle={styles.sheet}>
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>{plan.name}</Text>
                  <Text style={styles.meta}>
                    {plan.price === 0 ? `Plano gratuito · vigência de ${plan.duration_days} dias` : `${priceLabel(plan)} · vigência de ${plan.duration_days} dias`}
                  </Text>
                </View>
                {step !== "processing" && (
                  <Pressable onPress={closeCheckout} accessibilityRole="button" accessibilityLabel="Fechar" hitSlop={10}>
                    <Text style={styles.close}>✕</Text>
                  </Pressable>
                )}
              </View>

              {step === "free" && (
                <Card>
                  <Text style={styles.text}>Este plano é gratuito: não é preciso informar forma de pagamento.</Text>
                  {stepError ? <Notice kind="error">{stepError}</Notice> : null}
                  <Button title="Ativar plano gratuito" onPress={() => start("free")} />
                </Card>
              )}

              {step === "method" && (
                <Card>
                  <Text style={styles.rowTitle}>Forma de pagamento</Text>
                  {([["pix", "Pix — Banco do Brasil"], ["credit_card", "Cartão de crédito — Mercado Pago"], ["debit_card", "Cartão de débito — Mercado Pago"]] as [Method, string][])
                    .map(([value, label]) => (
                      <Pressable key={value} onPress={() => setMethod(value)} style={styles.option}
                        accessibilityRole="radio" accessibilityState={{ selected: method === value }}>
                        <View style={[styles.radio, method === value && styles.radioOn]} />
                        <Text style={styles.optionText}>{label}</Text>
                      </Pressable>
                    ))}
                  {method !== "pix" && method !== "free" ? <Text style={styles.meta}>{CARD_TEXT[method]}</Text> : null}
                  {stepError ? <Notice kind="error">{stepError}</Notice> : null}
                  <Button
                    title={method === "pix" ? "Gerar Pix" : method === "credit_card" ? "Continuar para crédito" : "Continuar para débito"}
                    onPress={() => start(method)}
                  />
                </Card>
              )}

              {step === "processing" && (
                <Card style={{ alignItems: "center" }}>
                  <ActivityIndicator size="large" color={colors.violet500} />
                  <Text style={styles.text}>Processando pagamento…</Text>
                </Card>
              )}

              {step === "pix" && payment && (
                <Card>
                  <Text style={styles.rowTitle}>Pague com Pix · {money.format(plan.price)}</Text>
                  {payment.qr_code_base64 && /^[A-Za-z0-9+/=]+$/.test(payment.qr_code_base64) ? (
                    <Image source={{ uri: `data:image/png;base64,${payment.qr_code_base64}` }} style={styles.qr} resizeMode="contain"
                      accessibilityLabel="QR Code Pix para pagar" />
                  ) : null}
                  {payment.pix_copia_e_cola ? (
                    <>
                      <Text style={styles.meta}>Código Pix copia e cola:</Text>
                      <Text selectable style={styles.code}>{payment.pix_copia_e_cola}</Text>
                      <Button title={copied ? "Copiado!" : "Copiar código Pix"} variant="secondary" onPress={async () => {
                        await Clipboard.setStringAsync(payment.pix_copia_e_cola || "");
                        setCopied(true);
                      }} />
                      <Text style={[styles.meta, pixExpired && { color: colors.danger }]}>
                        {deadline ? countdown(deadline, now) : "Pague pelo app do seu banco."}
                      </Text>
                    </>
                  ) : <Text style={styles.meta}>Aguardando a resposta do Banco do Brasil…</Text>}
                  {stepError ? <Notice kind="info">{stepError}</Notice> : null}
                  {pixExpired ? (
                    <>
                      <Notice kind="error">Este código expirou. Gere um novo para continuar.</Notice>
                      <Button title="Gerar novo código" onPress={() => start("pix")} />
                    </>
                  ) : (
                    <Button title="Já fiz o pagamento" loading={checking} onPress={() => check(payment.payment_id, false)} />
                  )}
                  <Button title="Voltar" variant="secondary" onPress={() => { pendingId.current = null; setStep("method"); }} />
                </Card>
              )}

              {step === "card" && (
                <Card>
                  <Text style={styles.text}>
                    O checkout seguro do Mercado Pago abre fora do app. Depois de pagar, volte para cá: a situação é conferida automaticamente.
                  </Text>
                  {stepError ? <Notice kind={payment ? "info" : "error"}>{stepError}</Notice> : null}
                  {payment?.payment_id ? (
                    <Button title="Atualizar situação" loading={checking} onPress={() => check(payment.payment_id, false)} />
                  ) : null}
                  {payment?.checkout_url ? (
                    <Button title="Abrir checkout novamente" variant="secondary" onPress={() => Linking.openURL(payment.checkout_url!)} />
                  ) : (
                    <Button title="Tentar de novo" variant="secondary" onPress={() => start(method)} />
                  )}
                </Card>
              )}

              {step === "result" && result && (
                <Card>
                  <Text style={[styles.resultIcon, { color: result.payment_status === "approved" ? colors.success : result.payment_status === "pending" ? "#9a6b00" : colors.danger }]}>
                    {result.payment_status === "approved" ? "✓" : result.payment_status === "pending" ? "…" : "×"}
                  </Text>
                  <Text style={[styles.title, { textAlign: "center" }]}>{RESULT_TITLE[result.payment_status] || "Situação do pagamento"}</Text>
                  {([
                    ["Plano", result.plan_name],
                    ["Valor", money.format(Number(result.amount))],
                    ["Forma de pagamento", METHOD_LABEL[result.payment_method || method] || result.payment_method || method],
                    ["Situação da assinatura", SUBSCRIPTION_STATUS[result.subscription_status] || result.subscription_status],
                    ...(result.start_date && result.end_date ? [["Vigência", `${formatDay(result.start_date)} até ${formatDay(result.end_date)}`]] : []),
                  ] as [string, string][]).map(([label, value]) => (
                    <View key={label} style={styles.row}>
                      <Text style={styles.meta}>{label}</Text>
                      <Text style={styles.resultValue}>{value}</Text>
                    </View>
                  ))}
                  {RESULT_NOTE[result.payment_status] ? <Text style={styles.meta}>{RESULT_NOTE[result.payment_status]}</Text> : null}
                  <Button title="Concluir" onPress={closeCheckout} />
                  {result.payment_status !== "approved" ? (
                    <Button title="Tentar novamente" variant="secondary" onPress={() => openCheckout(plan)} />
                  ) : null}
                </Card>
              )}
            </ScrollView>
          )}
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12, paddingBottom: 40 },
  sheet: { padding: 18, gap: 16, paddingBottom: 40 },
  title: { color: colors.violet900, fontSize: 20, fontWeight: "800" },
  subtitle: { color: colors.inkSoft, lineHeight: 20 },
  section: { color: colors.ink, fontSize: 17, fontWeight: "800", marginTop: 10 },
  empty: { color: colors.inkSoft },
  text: { color: colors.ink, fontSize: 15, lineHeight: 21 },
  meta: { color: colors.inkSoft, fontSize: 13, lineHeight: 18 },
  plan: { backgroundColor: colors.white, borderColor: colors.lavender100, borderWidth: 1, borderRadius: radius.md, padding: 16, gap: 8 },
  planFeatured: { borderColor: colors.violet500, borderWidth: 2 },
  ribbon: {
    alignSelf: "flex-start", backgroundColor: colors.yellow400, color: colors.violet900, fontWeight: "800", fontSize: 11,
    paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999, overflow: "hidden",
  },
  planName: { color: colors.violet900, fontWeight: "800", fontSize: 18 },
  price: { color: colors.ink, fontSize: 20, fontWeight: "800" },
  feature: { color: colors.ink, fontSize: 14 },
  current: { color: colors.success, fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  rowTitle: { color: colors.ink, fontWeight: "800", fontSize: 15, flexShrink: 1 },
  amount: { color: colors.violet900, fontWeight: "800" },
  danger: { color: colors.danger, fontWeight: "700" },
  close: { fontSize: 22, color: colors.inkSoft, paddingHorizontal: 4 },
  option: { flexDirection: "row", alignItems: "center", gap: 11, backgroundColor: colors.lavender050, borderRadius: radius.sm, padding: 14 },
  radio: { width: 19, height: 19, borderRadius: 10, borderWidth: 2, borderColor: colors.inkSoft },
  radioOn: { borderColor: colors.violet700, backgroundColor: colors.violet500 },
  optionText: { color: colors.ink, fontWeight: "600", flex: 1 },
  qr: { width: 220, height: 220, alignSelf: "center" },
  code: { color: colors.ink, backgroundColor: colors.lavender050, padding: 12, borderRadius: radius.sm, fontSize: 12 },
  resultIcon: { fontSize: 40, fontWeight: "800", textAlign: "center" },
  resultValue: { color: colors.ink, fontWeight: "700", flexShrink: 1, textAlign: "right" },
});
