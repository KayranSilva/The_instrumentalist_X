import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Linking from "expo-linking";
import { useEffect, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from "react-native";

import { Button, Card, Field, Notice } from "@/components/ui";
import { friendlyError } from "@/lib/errors";
import { deleteMyAccount, exportMyData, PRIVACY_URL, TERMS_URL } from "@/lib/legal";
import { colors } from "@/theme";

/** Direitos do titular (LGPD): documentos, baixar os dados e excluir a conta. */
export default function Privacy() {
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [external, setExternal] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem("ti_consent_external").then((value) => setExternal(value === "yes")).catch(() => undefined);
  }, []);

  async function toggleExternal() {
    const next = !external;
    setExternal(next);
    if (next) await AsyncStorage.setItem("ti_consent_external", "yes");
    else await AsyncStorage.removeItem("ti_consent_external");
  }

  async function download() {
    setExporting(true);
    setExportMessage(null);
    try {
      await exportMyData();
      setExportMessage({ kind: "success", text: "Arquivo gerado. Guarde-o em local seguro: ele contém seus dados pessoais." });
    } catch (err) {
      setExportMessage({ kind: "error", text: friendlyError(err, "Não foi possível gerar o arquivo.") });
    }
    setExporting(false);
  }

  function remove() {
    setDeleteError("");
    if (confirmation.trim().toUpperCase() !== "EXCLUIR") { setDeleteError("Digite EXCLUIR para confirmar."); return; }
    Alert.alert("Excluir minha conta", "Tem certeza? Sua conta e todos os seus dados serão apagados de vez.", [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Excluir de vez", style: "destructive", onPress: async () => {
          setDeleting(true);
          try {
            await deleteMyAccount(password, confirmation);
            // Sem sessão, o layout raiz volta sozinho para o login.
          } catch (err) {
            setDeleteError(friendlyError(err, "Não foi possível excluir a conta."));
            setDeleting(false);
          }
        },
      },
    ]);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Card>
          <Text style={styles.title}>Seus direitos</Text>
          <Text style={styles.text}>
            Pela LGPD você pode acessar, corrigir, levar e excluir seus dados. Para corrigir, use “Editar minhas informações”.
            O app não usa rastreamento nem publicidade; o áudio da prática é analisado no aparelho e não é enviado.
          </Text>
          <Button title="Política de Privacidade" variant="secondary" onPress={() => Linking.openURL(PRIVACY_URL)} />
          <Button title="Termos de Uso" variant="secondary" onPress={() => Linking.openURL(TERMS_URL)} />
        </Card>

        <Card>
          <Text style={styles.title}>Conteúdo de terceiros</Text>
          <Text style={styles.text}>
            Vídeos do YouTube e do Vimeo nas aulas recebem seu endereço IP. Situação atual: {external ? "permitido" : "bloqueado (pede permissão antes de carregar)"}.
          </Text>
          <Button title={external ? "Bloquear vídeos de terceiros" : "Permitir vídeos de terceiros"} variant="secondary" onPress={toggleExternal} />
        </Card>

        <Card>
          <Text style={styles.title}>Baixar meus dados</Text>
          <Text style={styles.text}>Gera um arquivo JSON com perfil, progresso, comunidade, assinaturas e aceites.</Text>
          {exportMessage && <Notice kind={exportMessage.kind}>{exportMessage.text}</Notice>}
          <Button title="Baixar meus dados" onPress={download} loading={exporting} />
        </Card>

        <Card>
          <Text style={[styles.title, { color: colors.danger }]}>Excluir minha conta</Text>
          <Text style={styles.text}>
            A exclusão é definitiva: apaga perfil, progresso, publicações, comentários, grupos que você criou, assinaturas e
            histórico. Se quiser, baixe seus dados antes.
          </Text>
          <Field label="Senha atual" value={password} onChangeText={setPassword} secure autoComplete="current-password" />
          <Field label="Digite EXCLUIR para confirmar" value={confirmation} onChangeText={setConfirmation} autoCapitalize="characters" />
          {deleteError ? <Notice kind="error">{deleteError}</Notice> : null}
          <Button title="Excluir minha conta" onPress={remove} loading={deleting} />
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 16, paddingBottom: 40 },
  title: { fontSize: 17, fontWeight: "800", color: colors.ink },
  text: { color: colors.inkSoft, fontSize: 14, lineHeight: 20 },
});
