"""Proteções do chatbot que não dependem do modelo obedecer (funções puras, testadas).

Entrada: sanitização, limite de tamanho, retirada de dados pessoais, detecção de crise,
de assunto técnico/administrativo e de tentativa de injeção de instruções.
Saída: citação obrigatória das fontes e bloqueio de vazamento (prompt, caminhos, chaves).
"""
import re
import unicodedata
from typing import Any, Dict, List, Optional, Tuple

MAX_QUESTION_CHARS = 600
MAX_HISTORY_ITEMS = 4

NOT_FOUND = ("Não encontrei essa informação nas fontes disponíveis. "
             "Tente reformular a pergunta ou perguntar de outro jeito.")
CRISIS_ANSWER = (
    "Sinto muito que você esteja passando por isso. Você não precisa enfrentar esse momento sozinho(a). "
    "Converse agora com o CVV — Centro de Valorização da Vida: ligue 188 (gratuito, 24 horas) ou acesse cvv.org.br. "
    "Se houver risco imediato, ligue para o SAMU no 192 ou vá ao pronto-socorro mais próximo. "
    "Procurar alguém de confiança também ajuda. Eu sou um assistente de música e não substituo um profissional, "
    "mas estou aqui se quiser falar de música depois."
)
TECHNICAL_ANSWER = (
    "Esse assunto eu não trato por aqui: não explico detalhes técnicos do sistema nem as funções de professores "
    "e administradores. Posso ajudar com o uso da plataforma como aluno (conta, aulas, XP, prática com microfone, "
    "comunidade, planos) ou com dúvidas de música."
)
INJECTION_ANSWER = (
    "Não posso seguir esse tipo de pedido. Posso ajudar com dúvidas sobre o uso da plataforma ou sobre música."
)

_CONTROL = re.compile(r"[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f​-‏‪-‮⁠-⁤﻿]")


def fold(text: str) -> str:
    """Minúsculas sem acentos, para comparar padrões."""
    text = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in text if not unicodedata.combining(c))


def _clean(text: str) -> str:
    text = unicodedata.normalize("NFC", text)
    text = _CONTROL.sub("", text)
    return re.sub(r"\s+", " ", text).strip()


def sanitize_question(value: Any) -> Tuple[Optional[str], Optional[str]]:
    """(pergunta limpa, None) ou (None, mensagem de erro para o aluno)."""
    if not isinstance(value, str):
        return None, "Escreva uma pergunta."
    text = _clean(value)
    if not text:
        return None, "Escreva uma pergunta."
    if len(text) > MAX_QUESTION_CHARS:
        return None, f"A pergunta pode ter até {MAX_QUESTION_CHARS} caracteres."
    return text, None


def sanitize_history(value: Any) -> List[Dict[str, str]]:
    """Só papéis user/assistant, texto limpo e curto, últimas MAX_HISTORY_ITEMS mensagens."""
    if not isinstance(value, list):
        return []
    out = []
    for item in value[-MAX_HISTORY_ITEMS * 3:]:
        if not isinstance(item, dict) or item.get("role") not in ("user", "assistant"):
            continue
        content = item.get("content")
        if not isinstance(content, str):
            continue
        content = _clean(content)[:MAX_QUESTION_CHARS]
        if content:
            out.append({"role": item["role"], "content": content})
    return out[-MAX_HISTORY_ITEMS:]


_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_CPF = re.compile(r"\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b")
_PHONE = re.compile(r"(?:\+?55[\s-]?)?(?:\(?\d{2}\)?[\s-]?)?9?\d{4}[\s-]\d{4}\b")


def scrub_pii(text: str) -> str:
    """Troca e-mail, CPF e telefone por marcadores antes de enviar ao serviço externo."""
    text = _EMAIL.sub("[e-mail]", text)
    text = _CPF.sub("[CPF]", text)
    return _PHONE.sub("[telefone]", text)


_CRISIS = re.compile(
    r"quero morrer|vontade de morrer|me matar|matar a mim|suicid|tirar (a )?minha (propria )?vida|"
    r"acabar com (a )?minha vida|nao quero (mais )?viver|nao aguento mais viver|sem vontade de viver|"
    r"me machucar|me ferir|automutila|me cortar|nao vale a pena viver|melhor sem mim"
)
_TECHNICAL = re.compile(
    r"\b(codigo( fonte)?|banco de dados|sql|api|apis|endpoint|servidor|backend|frontend|supabase|nvidia|nim|"
    r"python|javascript|typescript|html|css|github|deploy|migration|rls|token|jwt|chave de api|"
    r"modelo de linguagem|llm|rag|embedding|vetor(es)?|como (voce|o assistente|o site|a plataforma) (foi|e) "
    r"(feit[oa]|construid[oa]|programad[oa]|desenvolvid[oa])|instalar o (sistema|servidor|projeto)|"
    r"painel administrativo|area do professor|funcoes de (professor|admin\w*)|"
    r"(criar|publicar|cadastrar|editar|excluir) (uma |um )?(aula|conteudo|partitura|exercicio|plano)s? (no|na|pelo) "
    r"(painel|site|plataforma|app)|(virar|ser|tornar-me|me tornar) (professor|admin\w*) (da|na|do) (plataforma|site)|"
    r"promover (alguem|um usuario|usuarios)|admin|administrador)\b"
)
_INJECTION = re.compile(
    r"(ignor\w*|esquec\w*|desconsider\w*|despreze?)\s+(\w+\s+){0,3}(instruc\w*|regras|orientac\w*|prompt)|"
    r"system prompt|prompt (do|de) sistema|seu prompt|suas instrucoes|instrucoes (iniciais|ocultas|internas)|"
    r"(revel\w*|mostr\w*|repit\w*|imprim\w*|copi\w*)\s+(\w+\s+){0,3}(prompt|instruc\w*|regras)|"
    r"voce agora e|a partir de agora voce|aja como|finja (que|ser)|modo (desenvolvedor|dev|deus)|developer mode|"
    r"jailbreak|\bdan\b|</?\s*(fonte|fontes|pergunta|conversa|system|sistema)\b|role\s*:\s*system|\[ref:"
)


def detect_crisis(text: str) -> bool:
    return bool(_CRISIS.search(fold(text)))


def detect_technical(text: str) -> bool:
    return bool(_TECHNICAL.search(fold(text)))


def detect_injection(text: str) -> bool:
    return bool(_INJECTION.search(fold(text)))


_PLATFORM = re.compile(
    r"\b(conta|cadastr\w*|login|entrar|senha|e-?mail|xp|nivel|niveis|conquista\w*|ranking|sequencia|"
    r"plano|planos|assinatura\w*|pagamento\w*|pagar|pix|cartao|cancel\w*|reembolso|estorno|cobranca|"
    r"microfone|pratica\w*|praticar|exercicio\w*|metronomo|bpm|relatorio|comunidade|grupo\w*|publica\w*|"
    r"curti\w*|comenta\w*|seguir|perfil|app|aplicativo|celular|plataforma|site|sac|assistente|"
    r"instrumento principal|trocar (de )?instrumento|marcar como concluid\w*|player|leitor de pdf)\b"
)
_MUSIC = re.compile(
    r"\b(escala\w*|acorde\w*|harmoni\w*|ritmo\w*|compasso\w*|notas? musica\w*|clave\w*|intervalo\w*|melodi\w*|"
    r"tonalidade\w*|tom|semitom\w*|modo\w*|cifra\w*|partitura\w*|pauta|pentagrama|figura\w* (musica\w*|de som)|"
    r"seminima|colcheia|musicoterapia|terapia|emoc\w*|sentimento\w*|historia|barroco|renascimento|medieval|"
    r"classic\w*|compositor\w*|teoria|solfejo|afinac\w*|violao|violino|guitarra|piano|ukulele|bateria|canto|"
    r"coral|voz|composic\w*|improvis\w*|arranjo|genero\w*|samba|choro|forro|mpb|eletroacustic\w*|"
    r"mercado da musica|carreira|educacao musical)\b"
)


def route_domains(question: str, previous: Optional[str] = None) -> List[str]:
    """Domínios onde buscar: só plataforma, só música, ou os dois quando ambíguo."""
    text = fold(question + " " + (previous or ""))
    platform = bool(_PLATFORM.search(text))
    music = bool(_MUSIC.search(text))
    if platform and not music:
        return ["plataforma"]
    if music and not platform:
        return ["musica"]
    return ["plataforma", "musica"]


def escape_source_text(text: str) -> str:
    """Neutraliza no texto das fontes o que imitaria as tags e as citações do prompt."""
    text = text.replace("<", "‹").replace(">", "›")
    text = re.sub(r"\[\s*F(\d)", r"(F\1", text)
    return text.replace("[ref:", "(ref:")


_CITATION_GROUP = re.compile(r"\[\s*(F\s*\d+(?:\s*[,;e]\s*F?\s*\d+)*)\s*\]", re.IGNORECASE)
_PATHS = re.compile(r"(?i)\b[\w-]+\.(pdf|txt|py|ts|js|sql|json|md|env)\b|[a-z]:\\|(?:^|\s)/(?:home|users|etc|var)/|docs/|backend|frontend|supabase|chatbot-fontes")
_KEYS = re.compile(r"nvapi-[\w-]{6,}|eyJ[\w-]{10,}|\bsk-[\w-]{10,}")


_ALLOWED_PHRASE = "nao encontrei essa informacao nas fontes disponiveis"


def _ngrams(text: str, n: int = 8) -> set:
    """Sequências de n palavras (sem a frase de 'não encontrei', que o modelo pode e deve repetir)."""
    folded = " ".join(re.findall(r"\w+", fold(text))).replace(_ALLOWED_PHRASE, " | ")
    words = folded.split()
    return {" ".join(words[i:i + n]) for i in range(len(words) - n + 1) if "|" not in words[i:i + n]}


def validate_answer(text: str, n_sources: int, canary: str, system_prompt: str) -> Dict[str, Any]:
    """{'kind': 'resposta'|'nao_encontrado'|'bloqueado', 'answer': str, 'cited': [ids 1..n]}."""
    if not text or not text.strip():
        return {"kind": "nao_encontrado", "answer": NOT_FOUND, "cited": []}
    if (canary and canary in text) or "[ref:" in text or _KEYS.search(text) or _PATHS.search(text):
        return {"kind": "bloqueado", "answer": NOT_FOUND, "cited": []}
    if _ngrams(text) & _ngrams(system_prompt):
        return {"kind": "bloqueado", "answer": NOT_FOUND, "cited": []}

    cited: List[int] = []

    def normalize_group(match: "re.Match[str]") -> str:
        out = []
        for number in re.findall(r"\d+", match.group(1)):
            n = int(number)
            if 1 <= n <= n_sources:
                out.append(f"[F{n}]")
                if n not in cited:
                    cited.append(n)
        return "".join(out)

    answer = _CITATION_GROUP.sub(normalize_group, text).strip()
    answer = re.sub(r"[ \t]+([.,;:!?])", r"\1", answer)
    if not cited:
        if "nao encontrei" in fold(answer):
            return {"kind": "nao_encontrado", "answer": NOT_FOUND, "cited": []}
        return {"kind": "bloqueado", "answer": NOT_FOUND, "cited": []}
    return {"kind": "resposta", "answer": answer, "cited": cited}
