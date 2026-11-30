import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { Card, ErrorState, Loading, Segmented, StatusPill } from "@/components/ui";
import { friendlyError } from "@/lib/errors";
import {
  adminPayments, adminSubscriptions, formatDay, formatMoment, METHOD_LABEL, money, PAYMENT_STATUS, PERIOD_LABEL,
  statusTone, SUBSCRIPTION_STATUS, type PaymentRow, type Subscription,
} from "@/lib/plans";
import { colors, radius } from "@/theme";

/** Assinaturas e pagamentos de todos os alunos (só administradores). */
export default function AdminBilling() {
  const [tab, setTab] = useState<"subscriptions" | "payments">("subscriptions");
  const [data, setData] = useState<{ subscriptions: Subscription[]; payments: PaymentRow[] } | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [subscriptions, payments] = await Promise.all([adminSubscriptions(), adminPayments()]);
      setData({ subscriptions, payments });
      setError("");
    } catch (err) {
      setError(friendlyError(err, "Não foi possível carregar assinaturas e pagamentos."));
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const text = query.trim().toLowerCase();
  const subscriptions = useMemo(() => (data?.subscriptions || []).filter((item) =>
    !text || [item.student_name, item.plan_name_snapshot].some((value) => (value || "").toLowerCase().includes(text))), [data, text]);
  const payments = useMemo(() => (data?.payments || []).filter((item) =>
    !text || [item.student_name, item.plan_name].some((value) => (value || "").toLowerCase().includes(text))), [data, text]);

  if (!data) return error ? <ErrorState message={error} onRetry={load} /> : <Loading />;

  const active = data.subscriptions.filter((item) => item.status === "active").length;
  const approvedTotal = data.payments.filter((item) => item.status === "approved").reduce((sum, item) => sum + Number(item.amount), 0);

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.violet500}
        onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
    >
      <View style={styles.stats}>
        <View style={styles.stat}><Text style={styles.statValue}>{active}</Text><Text style={styles.statLabel}>assinaturas ativas</Text></View>
        <View style={styles.stat}><Text style={styles.statValue}>{money.format(approvedTotal)}</Text><Text style={styles.statLabel}>em pagamentos aprovados</Text></View>
      </View>
      <Segmented value={tab} onChange={setTab}
        options={[{ value: "subscriptions", label: `Assinaturas · ${data.subscriptions.length}` }, { value: "payments", label: `Pagamentos · ${data.payments.length}` }]} />
      <TextInput value={query} onChangeText={setQuery} placeholder="Buscar por aluno ou plano…" placeholderTextColor={colors.inkSoft} style={styles.search} />

      {tab === "subscriptions" && (subscriptions.length ? subscriptions.map((item) => (
        <Card key={item.id}>
          <View style={styles.row}>
            <Text style={styles.name}>{item.student_name || "Aluno"}</Text>
            <StatusPill label={SUBSCRIPTION_STATUS[item.status] || item.status} tone={statusTone(item.status)} />
          </View>
          <Text style={styles.meta}>{item.plan_name_snapshot} · {money.format(Number(item.amount_snapshot))} · {PERIOD_LABEL[item.billing_period_snapshot] || item.billing_period_snapshot}</Text>
          <Text style={styles.meta}>{item.start_date && item.end_date ? `${formatDay(item.start_date)} até ${formatDay(item.end_date)}` : "Sem vigência"}</Text>
        </Card>
      )) : <Text style={styles.empty}>Nenhuma assinatura encontrada.</Text>)}

      {tab === "payments" && (payments.length ? payments.map((item) => (
        <Card key={item.id}>
          <View style={styles.row}>
            <Text style={styles.name}>{item.student_name || "Aluno"}</Text>
            <StatusPill label={PAYMENT_STATUS[item.status] || item.status} tone={statusTone(item.status)} />
          </View>
          <Text style={styles.meta}>{item.plan_name} · {money.format(Number(item.amount))}</Text>
          <Text style={styles.meta}>{METHOD_LABEL[item.payment_method] || item.payment_method} · {formatMoment(item.created_at)}</Text>
        </Card>
      )) : <Text style={styles.empty}>Nenhum pagamento encontrado.</Text>)}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 12, paddingBottom: 40 },
  stats: { flexDirection: "row", gap: 10 },
  stat: { flex: 1, backgroundColor: colors.white, borderRadius: radius.md, padding: 12, borderWidth: 1, borderColor: colors.lavender100 },
  statValue: { fontSize: 18, fontWeight: "800", color: colors.violet900 },
  statLabel: { color: colors.inkSoft, fontSize: 12 },
  search: {
    borderWidth: 1, borderColor: colors.violet300, borderRadius: radius.sm, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 15, color: colors.ink, backgroundColor: colors.white,
  },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  name: { color: colors.ink, fontWeight: "800", fontSize: 15, flexShrink: 1 },
  meta: { color: colors.inkSoft, fontSize: 13 },
  empty: { color: colors.inkSoft, textAlign: "center", marginTop: 16 },
});
