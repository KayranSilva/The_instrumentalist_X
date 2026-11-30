import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import {
  Alert, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button, Card, Chips, ErrorState, Field, Loading, Notice, StatusPill } from "@/components/ui";
import { friendlyError } from "@/lib/errors";
import {
  adminListPlans, adminSavePlan, adminTogglePlan, money, PERIOD_LABEL, PERIOD_UNIT,
  type BillingPeriod, type Plan, type PlanInput,
} from "@/lib/plans";
import { colors } from "@/theme";

const EMPTY: PlanInput = {
  name: "", description: "", price: "", billing_period: "monthly", duration_days: "30", features: "", is_active: true, is_featured: false,
};
const DEFAULT_DAYS: Record<BillingPeriod, string> = { monthly: "30", quarterly: "90", semiannual: "180", annual: "365" };

/** Cadastro de planos (só administradores). Não há exclusão: desative o plano. */
export default function AdminPlans() {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState<Plan | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<PlanInput>(EMPTY);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setPlans(await adminListPlans());
      setError("");
    } catch (err) {
      setError(friendlyError(err, "Não foi possível carregar os planos."));
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  function edit(plan: Plan | null) {
    setEditing(plan);
    setFormError("");
    setForm(plan ? {
      name: plan.name, description: plan.description || "", price: String(plan.price).replace(".", ","),
      billing_period: plan.billing_period, duration_days: String(plan.duration_days), features: plan.features.join("\n"),
      is_active: plan.is_active !== false, is_featured: Boolean(plan.is_featured),
    } : EMPTY);
    setOpen(true);
  }

  async function save() {
    setSaving(true);
    setFormError("");
    try {
      const message = await adminSavePlan(form, editing?.id);
      setOpen(false);
      Alert.alert(message);
      await load();
    } catch (err) {
      setFormError(friendlyError(err, "Não foi possível salvar o plano."));
    }
    setSaving(false);
  }

  async function toggle(plan: Plan) {
    try {
      await adminTogglePlan(plan);
      await load();
    } catch (err) {
      Alert.alert("Ops", friendlyError(err, "Não foi possível atualizar o plano."));
    }
  }

  if (!plans) return error ? <ErrorState message={error} onRetry={load} /> : <Loading />;

  return (
    <>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.violet500}
          onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      >
        <Button title="+ Cadastrar plano" onPress={() => edit(null)} />
        <Text style={styles.meta}>Assinaturas já feitas guardam uma cópia do plano: editar aqui não muda o que o aluno já contratou.</Text>
        {error ? <Notice kind="error">{error}</Notice> : null}
        {!plans.length ? <Text style={styles.meta}>Nenhum plano cadastrado ainda.</Text> : null}
        {plans.map((plan) => (
          <Card key={plan.id}>
            <View style={styles.row}>
              <Text style={styles.name}>{plan.name}{plan.is_featured ? "  ★" : ""}</Text>
              <StatusPill label={plan.is_active ? "Ativo" : "Inativo"} tone={plan.is_active ? "ok" : "neutral"} />
            </View>
            <Text style={styles.price}>{plan.price === 0 ? "Grátis" : `${money.format(plan.price)} / ${PERIOD_UNIT[plan.billing_period]}`}</Text>
            <Text style={styles.meta}>{PERIOD_LABEL[plan.billing_period]} · {plan.duration_days} dias · {plan.features.length} benefícios</Text>
            <View style={styles.actions}>
              <Pressable onPress={() => edit(plan)} hitSlop={6}><Text style={styles.action}>Editar</Text></Pressable>
              <Pressable onPress={() => toggle(plan)} hitSlop={6}>
                <Text style={[styles.action, plan.is_active && { color: colors.danger }]}>{plan.is_active ? "Desativar" : "Ativar"}</Text>
              </Pressable>
            </View>
          </Card>
        ))}
      </ScrollView>

      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.lavender050 }}>
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
            <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
              <View style={styles.row}>
                <Text style={styles.title}>{editing ? "Editar plano" : "Cadastrar plano"}</Text>
                <Pressable onPress={() => setOpen(false)} hitSlop={10} accessibilityLabel="Fechar"><Text style={styles.close}>✕</Text></Pressable>
              </View>
              <Field label="Nome *" value={form.name} maxLength={120} onChangeText={(name) => setForm({ ...form, name })} />
              <Field label="Descrição" value={form.description} maxLength={1000} multiline style={{ minHeight: 70, textAlignVertical: "top" }}
                onChangeText={(description) => setForm({ ...form, description })} />
              <Field label="Preço (R$) *" value={form.price} keyboardType="decimal-pad" placeholder="0,00 para gratuito"
                onChangeText={(price) => setForm({ ...form, price })} />
              <View style={{ gap: 8 }}>
                <Text style={styles.label}>Período de cobrança</Text>
                <Chips
                  value={form.billing_period}
                  onChange={(period) => setForm({
                    ...form, billing_period: period,
                    duration_days: form.duration_days === DEFAULT_DAYS[form.billing_period] ? DEFAULT_DAYS[period] : form.duration_days,
                  })}
                  options={(Object.keys(PERIOD_LABEL) as BillingPeriod[]).map((value) => ({ value, label: PERIOD_LABEL[value] }))}
                />
              </View>
              <Field label="Vigência (dias) *" value={form.duration_days} keyboardType="number-pad"
                onChangeText={(duration_days) => setForm({ ...form, duration_days })} />
              <Field label="Benefícios (um por linha, até 12)" value={form.features} multiline style={{ minHeight: 100, textAlignVertical: "top" }}
                onChangeText={(features) => setForm({ ...form, features })} />
              <View style={styles.switchRow}>
                <Text style={styles.label}>Plano ativo (aparece para os alunos)</Text>
                <Switch value={form.is_active} onValueChange={(is_active) => setForm({ ...form, is_active })}
                  trackColor={{ true: colors.violet500, false: colors.violet300 }} />
              </View>
              <View style={styles.switchRow}>
                <Text style={styles.label}>Destacar este plano</Text>
                <Switch value={form.is_featured} onValueChange={(is_featured) => setForm({ ...form, is_featured })}
                  trackColor={{ true: colors.violet500, false: colors.violet300 }} />
              </View>
              {formError ? <Notice kind="error">{formError}</Notice> : null}
              <Button title={editing ? "Salvar alterações" : "Cadastrar plano"} onPress={save} loading={saving} />
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 14, paddingBottom: 40 },
  title: { fontSize: 20, fontWeight: "800", color: colors.violet900 },
  close: { fontSize: 22, color: colors.inkSoft },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  name: { color: colors.ink, fontWeight: "800", fontSize: 16, flexShrink: 1 },
  price: { color: colors.violet900, fontWeight: "800", fontSize: 18 },
  meta: { color: colors.inkSoft, fontSize: 13 },
  label: { color: colors.ink, fontWeight: "600", fontSize: 14, flexShrink: 1 },
  actions: { flexDirection: "row", gap: 18 },
  action: { color: colors.violet700, fontWeight: "700" },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
});
