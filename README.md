# The Instrumentalist X

Plataforma de ensino de música, com site e app de celular. O aluno assiste às aulas, **pratica tocando no microfone** e recebe na hora um relatório do que acertou, do que errou e do que precisa melhorar. O progresso vira XP, nível, sequência de dias e conquistas. Tudo isso num ambiente com comunidade, assistente de dúvidas e área do professor.

> Instrumentos: violão, guitarra, piano, ukulele, violino, bateria, canto e composição.

---

## Sumário

**Sobre o projeto**
- [Funcionalidades](#funcionalidades)
- [Tecnologias](#tecnologias)
- [Arquitetura](#arquitetura)
- [Estrutura de pastas](#estrutura-de-pastas)
- [Segurança e LGPD](#segurança-e-lgpd)
- [Como funciona por dentro](#como-funciona-por-dentro)

**Como rodar (passo a passo)**
1. [Pré-requisitos](#1-pré-requisitos)
2. [Baixar o projeto](#2-baixar-o-projeto)
3. [Criar o projeto no Supabase](#3-criar-o-projeto-no-supabase)
4. [Configurar o `.env`](#4-configurar-o-env)
5. [Criar o banco (migrations)](#5-criar-o-banco-migrations)
6. [Configurar a autenticação](#6-configurar-a-autenticação)
7. [Compilar o site](#7-compilar-o-site)
8. [Rodar o servidor](#8-rodar-o-servidor)
9. [Criar a conta de administrador](#9-criar-a-conta-de-administrador)
10. [Testar o fluxo completo](#10-testar-o-fluxo-completo)
11. [(Opcional) Ativar o assistente do SAC](#11-opcional-ativar-o-assistente-do-sac)
12. [(Opcional) Rodar o app no celular](#12-opcional-rodar-o-app-no-celular)
13. [Testes automáticos](#13-testes-automáticos)
14. [Antes de publicar (checklist)](#14-antes-de-publicar-checklist)
15. [Problemas comuns](#15-problemas-comuns)

---

## Funcionalidades

### Para o aluno
- **Aulas, músicas e partituras** organizadas por instrumento, com o instrumento principal em primeiro lugar. O player aceita vídeo e áudio enviados, YouTube, Vimeo e PDF.
- **Prática com microfone**, nas aulas que têm exercício:
  - **Notas:** uma nota por clique do metrônomo, nos níveis Fácil (60 BPM), Médio (120) e Difícil (180).
  - **Acordes — sequência livre:** os acordes na ordem, no ritmo do aluno.
  - **Acordes — música:** acordes e batida seguindo o metrônomo.
  - No fim aparece um relatório com acertos, tempo, avisos e uma dica. **O áudio é analisado no próprio aparelho e nunca é enviado.**
- **Jornada gamificada:**
  - +20 XP por conteúdo concluído e até +8 XP por prática válida;
  - nível a cada 100 XP;
  - sequência de dias;
  - conquistas e ranking da comunidade.
- **Comunidade:** feed com links musicais, curtidas, comentários, seguir pessoas (amizade quando é mútuo), grupos com conversas e informes oficiais.
- **Planos e pagamentos:** Pix (Banco do Brasil) ou cartão (Mercado Pago), sem renovação automática. Há a lista de assinaturas, o histórico e o cancelamento.
- **SAC:** perguntas frequentes com busca e um **assistente com IA** que responde só com base no guia da plataforma e em fontes musicais, sempre citando de onde tirou cada informação.
- **Minha conta:** editar nome, foto, instrumento, e-mail e senha; baixar todos os dados e excluir a conta.

### Para o professor e o administrador
- **Painel:** publicar, editar, salvar como rascunho e excluir conteúdos, com envio de arquivo de até 50 MB ou link.
- **Editor de exercícios:** notas ou acordes. Ele também sugere as notas e os acordes automaticamente a partir do áudio da aula.
- **Administradores:** mudam o papel dos usuários (aluno, professor, admin), cadastram planos e acompanham as assinaturas e os pagamentos.

### App de celular
O app (Android e iOS, pelo Expo Go) tem **as mesmas funções do site**, organizadas em quatro abas: Início, Aulas, Comunidade e Conta.

## Tecnologias

| Camada | Tecnologia |
| --- | --- |
| Site | HTML + CSS + **TypeScript** compilado para JavaScript puro (sem framework nem bundler) |
| Servidor | **Python 3.10+**, só com a biblioteca padrão (`http.server`), sem dependências |
| Banco, login e arquivos | **Supabase** (PostgreSQL, Auth, Storage e pgvector), com Row Level Security |
| App | **Expo SDK 57** + Expo Router + React Native, em TypeScript |
| Análise de áudio | Web Audio API e AudioWorklet (algoritmo YIN para notas; cromagrama para acordes) |
| Assistente | RAG com NVIDIA NIM (embeddings, rerank e modelo de linguagem) + pgvector |
| Pagamentos | Pix do Banco do Brasil e Checkout do Mercado Pago |

## Arquitetura

```
 Navegador (FrontEnd/)            Celular (mobile/, Expo Go)
        │                                 │
        │  HTML/JS + API                  │  direto no Supabase (aulas, comunidade, conta)
        ▼                                 │  e no backend (pagamentos, assistente, prática)
  BackEnd/server.py  ◄────────────────────┤
   (Python, porta 8001)                   │
        │ repassa o token do próprio usuário
        ▼                                 ▼
                 Supabase (Postgres + Auth + Storage)
           Row Level Security decide o que cada papel pode fazer
```

- O servidor **não guarda senhas** e, fora o módulo de pagamentos, não usa a chave `service_role`. Ele repassa o token do próprio usuário, e as regras do banco (RLS) decidem o que cada pessoa pode ler ou gravar.
- Papel, XP e nível só mudam por funções do banco. Mesmo chamando a API diretamente, o aluno não consegue alterar esses valores.

## Estrutura de pastas

```
.
├── BackEnd/                  Servidor Python
│   ├── server.py             Servidor HTTP + tabela de rotas (ROUTES) — ponto de entrada
│   ├── security.py           Cabeçalhos de segurança, CORS, limite de tentativas, política de senha
│   ├── auth.py               Cadastro, login, recuperação de senha, sessão
│   ├── account.py            Dados da própria conta (nome, foto, e-mail, senha)
│   ├── privacy.py, legal.py  LGPD: aceite dos termos, exportar e excluir a conta
│   ├── users.py              Papéis de usuário (admin)
│   ├── content.py            Conteúdos e uploads do painel
│   ├── exercise.py           Gabaritos dos exercícios com microfone
│   ├── homepage.py           Dados da home (progresso, jornada)
│   ├── community.py          Comunidade
│   ├── plans.py              Planos, assinaturas e histórico
│   ├── payment_gateway.py    Integração Banco do Brasil / Mercado Pago
│   ├── chatbot.py, chat_*.py Assistente do SAC (RAG + proteções)
│   ├── supabase_client.py    Chamadas ao Supabase e leitura do .env
│   └── login.py              Atalho antigo: também sobe o servidor
├── FrontEnd/                 Site
│   ├── *.html                Páginas (index = landing, login, home, practice, community, profile, plans, sac, admin, termos, privacidade…)
│   ├── src/*.ts              Código TypeScript (edite aqui)
│   ├── js/*.js               JavaScript gerado pelo `npm run build` (o navegador lê estes)
│   ├── css/                  Estilos
│   └── images/
├── mobile/                   App Expo (src/app = telas, src/lib = regras e acesso a dados)
├── supabase/
│   ├── migrations/           Estrutura do banco (rodar em ordem)
│   └── seed.sql              Aulas de exemplo (opcional)
├── docs/                     Especificações e fontes do assistente
├── tools/                    Scripts de ingestão e avaliação do assistente
├── tests/                    Testes (Node e Python)
├── .env.example              Modelo das variáveis do servidor
└── package.json              Build e testes do site
```

## Segurança e LGPD

**Segurança**
- Cabeçalhos em todas as respostas:
  - `Content-Security-Policy`: só scripts do próprio site, sem `eval` nem script inline;
  - `X-Frame-Options`, `X-Content-Type-Options` e `Referrer-Policy`;
  - `Permissions-Policy`: microfone só na própria origem;
  - `HSTS` quando o site está em HTTPS.
- CORS fechado por padrão.
- Limite de tentativas por IP:
  - login: 10 a cada 5 min;
  - cadastro: 5 por hora;
  - recuperação de senha: 5 a cada 15 min;
  - troca de e-mail ou senha, exportação e exclusão de conta: 5 a cada 15 min.
- Senha com 8 a 72 caracteres, com letras e números. Trocar e-mail ou senha e excluir a conta pedem a senha atual.
- Regras de acesso no banco (RLS) em todas as tabelas. O banco só aceita links `http(s)` nas publicações e `https` na foto de perfil.
- Erros internos não expõem detalhes, e o servidor não grava log de requisições.

**LGPD**
- [Termos de Uso](FrontEnd/termos.html) e [Política de Privacidade](FrontEnd/privacidade.html), com o aceite obrigatório (e a confirmação de idade) registrado no cadastro.
- Quando os documentos mudam, a plataforma pede um novo aceite.
- Aviso de cookies. Google Fonts e os vídeos do YouTube/Vimeo só carregam com permissão, que pode ser mudada em "Preferências de cookies", no rodapé.
- Direitos do titular dentro da plataforma: corrigir, baixar (JSON) e excluir os dados.
- Minimização de dados:
  - o áudio da prática não sai do aparelho;
  - as conversas com o assistente não são salvas;
  - e-mail, CPF e telefone são removidos das perguntas antes de irem para a IA.

## Como funciona por dentro

<details>
<summary><b>Prática com microfone (notas)</b></summary>

- A detecção usa o algoritmo YIN e roda no navegador (`FrontEnd/src/pitch.ts`). A avaliação fica em `exercise-score.ts`.
- O relatório mostra:
  - notas certas e notas no tempo;
  - se o aluno tende a adiantar ou atrasar;
  - oitava diferente, que aparece só como aviso e não conta como erro;
  - problemas nota a nota e uma dica.
- Só as porcentagens vão para o banco, para calcular o XP. O limite é de 30 XP de prática por dia.
- No app, a mesma página `practice.html` roda dentro de um WebView, servida pelo backend em HTTPS.
- Especificação: `docs/superpowers/specs/2026-11-07-aula-reconhecimento-audio-design.md`.
</details>

<details>
<summary><b>Exercícios de acordes</b></summary>

- Disponíveis para violão, guitarra, ukulele e piano.
- Qualidades de acorde aceitas: maior, m, 7, m7, maj7, sus2, sus4, dim e aug. Bemóis viram sustenidos (`Bb` → `A#`).
- **Sequência livre:** não tem metrônomo. A gravação para com **Parar**, depois de uns 4 s de silêncio ou ao chegar a 3 min.
- **Música:**
  - compasso 4/4 ou 3/4;
  - batida em colcheias (↓ ↑ ·), que pode mudar em cada trecho;
  - `G*2 C D` significa G por 2 compassos, depois C e depois D.
- **Limitações:**
  - a direção da batida é só uma estimativa e gera aviso;
  - acordes com as mesmas notas principais (C × Cmaj7) podem se confundir;
  - ataques suaves podem passar despercebidos.
- Os parâmetros ficam em `CHORD_SETTINGS` (`FrontEnd/src/chord.ts`).
- Especificação: `docs/superpowers/specs/2026-11-28-reconhecimento-acordes-design.md`.
</details>

<details>
<summary><b>Assistente do SAC (RAG)</b></summary>

1. A pergunta vira um vetor pelo NVIDIA NIM.
2. O Supabase (pgvector) busca os 20 trechos mais parecidos.
3. O reranker escolhe até 5 trechos relevantes.
4. Só então o modelo responde, citando as fontes. Sem trecho relevante, ele diz que não encontrou.

As proteções ficam em `BackEnd/chat_guardrails.py`:
- limite de 600 caracteres por pergunta;
- remoção de dados pessoais antes do envio;
- resposta fixa com CVV 188 e SAMU 192 quando há relato de sofrimento;
- recusa de tentativas de mudar as instruções;
- citação obrigatória.

Limites de uso:
- por aluno: 20 mensagens por dia e 5 por minuto;
- no servidor: 30 chamadas por minuto somando todos os alunos, com cache de 24 h.

> ⚠️ O acesso gratuito do NVIDIA NIM é um *trial*, só para testes e avaliação internos, não para produção. Para produção, troque `NIM_BASE_URL` e os modelos por um provedor compatível com a API da OpenAI e rode a ingestão de novo.

Para mudar o que o assistente sabe sobre a plataforma, edite `docs/chatbot-fontes/plataforma/guia-da-plataforma.md` e rode `python tools/ingest/ingest.py --only guia-da-plataforma`.

Para adicionar um livro ou PDF:
1. Coloque o arquivo em `docs/chatbot-fontes/`. Os PDFs não vão para o Git, por direitos autorais.
2. Cadastre a fonte em `docs/chatbot-fontes/fontes.json`.
3. Rode `python tools/ingest/extract_pdfs.py --only <id>`.
4. Rode `python tools/ingest/ingest.py --only <id>`.
</details>

<details>
<summary><b>Rotas da API</b></summary>

Todas as rotas ficam na tabela `ROUTES`, em `BackEnd/server.py`. Cada rota diz o método, o caminho, se exige login e o grupo de limite de tentativas. As que exigem login esperam `Authorization: Bearer <access_token>`.

- **Públicas:** `/instruments`, `/register`, `/login`, `/recover`, `/refresh` e os webhooks de pagamento.
- **Conta:** `/me`, `/me/account`, `/me/profile`, `/me/email`, `/me/password`, `/me/consents`, `/me/export` e `/me/delete`.
- **Aulas:** `/homepage`, `/content/<id>/complete`, `/content/<id>/practice` e `/content/<id>/exercise`.
- **Comunidade, assistente e planos:** `/community/...`, `/chat`, `/plans`, `/my/...` e `/payments/...`.
- **Painel:** `/admin/content`, `/admin/users`, `/admin/plans`, `/admin/subscriptions` e `/admin/payments`.
</details>

---

# Como rodar (passo a passo)

Os comandos abaixo são executados num terminal **aberto na pasta raiz do projeto**, exceto quando o passo disser outra coisa. No Windows, use o PowerShell.

## 1. Pré-requisitos

Instale:

| Programa | Versão | Para quê | Como conferir |
| --- | --- | --- | --- |
| [Python](https://www.python.org/downloads/) | 3.10 ou mais nova | servidor | `python --version` |
| [Node.js](https://nodejs.org/) | 18 ou mais novo | compilar o site e rodar o app | `node --version` |
| Git (opcional) | qualquer | baixar o projeto | `git --version` |
| Chrome ou Firefox | atual | usar o site com microfone | — |

Você também precisa de uma conta gratuita no [Supabase](https://supabase.com).

> No Windows, ao instalar o Python marque **"Add Python to PATH"**. Se o comando `python` não funcionar, use `py`.

## 2. Baixar o projeto

```bash
git clone https://github.com/KayranSilva/The_instrumentalist_X.git
cd The_instrumentalist_X
```

(Ou baixe o ZIP pelo GitHub, extraia e abra o terminal dentro da pasta extraída.)

## 3. Criar o projeto no Supabase

1. Entre em [supabase.com](https://supabase.com) e clique em **New project**. Guarde a senha do banco num lugar seguro.
2. Quando o projeto ficar pronto, abra **Project Settings → API** (ou **API Keys**) e copie:
   - a **Project URL**, que tem o formato `https://xxxx.supabase.co`;
   - a chave **anon / publishable**, que começa com `eyJ...` ou `sb_publishable_...`.

> A chave anon/publishable é pública por natureza: quem protege os dados são as regras do banco (RLS). **Nunca** use a chave `service_role` / `sb_secret_` no site nem no app.

## 4. Configurar o `.env`

Copie o modelo:

```bash
# Windows (PowerShell)
Copy-Item .env.example .env
# macOS / Linux
cp .env.example .env
```

Abra o `.env` num editor e preencha **pelo menos** estas variáveis:

```
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_ANON_KEY=sua_chave_anon_ou_publishable
```

Regras importantes:
- Escreva sem espaço depois do `=` e sem aspas.
- O `.env` **nunca vai para o Git**, porque está no `.gitignore`. Para confirmar, rode `git check-ignore .env`: a resposta tem que ser `.env`.
- O resto do arquivo já vem com valores padrão. Por enquanto, deixe `NVIDIA_API_KEY` como está (o passo 11 explica) e **não** coloque a `SUPABASE_SERVICE_ROLE_KEY`, que só é usada quando os pagamentos forem ativados.

## 5. Criar o banco (migrations)

1. No painel do Supabase, abra **SQL Editor → New query**.
2. Abra cada arquivo da pasta `supabase/migrations/` **nesta ordem**, copie todo o conteúdo, cole no editor e clique em **Run**. Espere aparecer "Success" antes de passar para o próximo:

   | # | Arquivo | O que cria |
   | --- | --- | --- |
   | 1 | `20260914000000_initial_schema.sql` | tabelas principais |
   | 2 | `20261017000000_instruments_and_content_updates.sql` | instrumentos |
   | 3 | `20261017000100_backfill_missing_profiles.sql` | ajuste de perfis |
   | 4 | `20261018000000_security_progress_and_admin.sql` | segurança, XP e admin |
   | 5 | `20261018000100_community.sql` | comunidade |
   | 6 | `20261019000100_community_hardening.sql` | regras da comunidade |
   | 7 | `20261107000000_lesson_exercises.sql` | exercícios com microfone |
   | 8 | `20261108000000_plans_and_simulated_payments.sql` | planos |
   | 9 | `20261108000100_cancel_subscription.sql` | cancelamento |
   | 10 | `20261109000000_practice_xp.sql` | XP da prática |
   | 11 | `20261128000000_lesson_exercises_chords.sql` | exercícios de acordes |
   | 12 | `20261129000000_chatbot_rag.sql` | base do assistente |
   | 13 | `20261130000000_real_payments.sql` | pagamentos reais (as chaves só entram depois) |
   | 14 | `20261201000000_lgpd_privacy.sql` | LGPD: aceite, exportar e excluir conta |

3. (Opcional) Rode também `supabase/seed.sql` para ter aulas de exemplo em todos os instrumentos.

> Se você usa a CLI do Supabase com o projeto vinculado, `supabase db push` aplica todas de uma vez.

## 6. Configurar a autenticação

No Supabase, abra **Authentication → URL Configuration** e preencha:
- **Site URL:** `http://localhost:8001`
- **Redirect URLs:** adicione `http://localhost:8001/**`

Sem isso, os links de confirmação de e-mail e de "Esqueci minha senha" não voltam para o site.

Em **Authentication → Providers → Email** (ou **Sign In / Providers**), recomendo aumentar o tamanho mínimo de senha para **8**, igual à regra da plataforma.

## 7. Compilar o site

```bash
npm install
npm run build
```

O `npm run build` transforma o TypeScript de `FrontEnd/src/` no JavaScript de `FrontEnd/js/`. **Rode de novo sempre que editar um arquivo `.ts`**, porque o navegador só lê os `.js`.

## 8. Rodar o servidor

```bash
python BackEnd/server.py
```

Deve aparecer `The Instrumentalist rodando em http://localhost:8001`. Avisos sobre o chatbot nessa hora são normais se você ainda não fez o passo 11.

Abra **http://localhost:8001** no Chrome ou Firefox. Para parar o servidor, use `Ctrl + C`.

> O microfone só funciona em `localhost` ou em `https://`. Use fone de ouvido na prática, para o som do metrônomo não ser captado.

## 9. Criar a conta de administrador

1. No site, clique em **Começar** e crie sua conta. Se o Supabase pedir, confirme o e-mail pelo link recebido.
2. No Supabase, abra o **SQL Editor** e rode o comando abaixo, trocando pelo seu e-mail:
   ```sql
   update public.profiles set role = 'admin'
   where id = (select id from auth.users where email = 'SEU-EMAIL');
   ```
3. Saia da conta e entre de novo: agora aparece o **Painel**. Pelo painel, na aba **Usuários**, você promove outras pessoas a professor ou admin sem precisar de SQL.

## 10. Testar o fluxo completo

1. **Criar um exercício (como professor/admin):**
   1. No **Painel**, crie uma **Aula** de violão, guitarra ou piano, com arquivo ou link.
   2. Marque **Exercício com reconhecimento de áudio**, escolha o tipo **Notas** e digite `C4 D4 E4 F4 G4 A4 B4 C5`.
   3. Clique em **▶ Ouvir** para conferir e publique.
2. **Praticar (como aluno):**
   1. Na home, abra a aula e clique em **🎤 Praticar com microfone**.
   2. Teste o microfone, escolha o nível **Fácil** e toque a escala depois da contagem.
   3. Leia o relatório e confira o XP na home.
3. **Comunidade:** publique, curta e comente, siga alguém, crie um grupo e mande uma mensagem.
4. **Conta:** em **Meu perfil**:
   1. edite seus dados;
   2. clique em **Baixar meus dados**;
   3. confira as **Preferências de cookies** no rodapé.

## 11. (Opcional) Ativar o assistente do SAC

1. Crie uma chave em [build.nvidia.com](https://build.nvidia.com) (**Get API Key**) e coloque no `.env`:
   ```
   NVIDIA_API_KEY=nvapi-...
   INGEST_ADMIN_EMAIL=o-email-da-sua-conta-admin
   ```
2. Instale o leitor de PDF, usado só pelos scripts de ingestão:
   ```bash
   python -m pip install -r tools/requirements-ingest.txt
   ```
3. Se você tiver os PDFs das fontes musicais em `docs/chatbot-fontes/`, extraia o texto:
   ```bash
   python tools/ingest/extract_pdfs.py
   ```
4. Indexe a base. O script pede a senha da conta admin e não a salva:
   ```bash
   python tools/ingest/ingest.py --dry-run   # só conta os trechos, sem rede
   python tools/ingest/ingest.py             # envia de verdade (~7 min na primeira vez)
   ```
5. Reinicie o servidor (`Ctrl + C` e depois `python BackEnd/server.py`). Entre logado e abra **SAC** no menu, ou o botão redondo no canto da tela.

## 12. (Opcional) Rodar o app no celular

1. Instale o **Expo Go** no celular (Play Store ou App Store). Ele precisa ser compatível com o **SDK 57**.
2. Configure o app:
   ```bash
   cd mobile
   Copy-Item .env.example .env     # macOS/Linux: cp .env.example .env
   npm install
   ```
   No `mobile/.env`, preencha:
   ```
   EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co        # o mesmo do .env da raiz
   EXPO_PUBLIC_SUPABASE_ANON_KEY=sua_chave_anon_ou_publishable
   EXPO_PUBLIC_API_URL=https://endereco-https-do-backend
   ```
   Esse arquivo vai dentro do app: **coloque só valores públicos**, nunca chaves secretas.
3. O `EXPO_PUBLIC_API_URL` precisa ser um endereço **HTTPS** que o celular consiga acessar. Ele é usado por pagamentos, assistente e prática com microfone. Para testar, deixe o servidor do passo 8 rodando e, **em outro terminal**, abra um túnel:
   ```bash
   cloudflared tunnel --url http://localhost:8001
   # ou: ngrok http 8001
   ```
   Copie o endereço `https://...` que aparecer para o `EXPO_PUBLIC_API_URL`. Se quiser testar a confirmação de e-mail, adicione esse endereço também nas *Redirect URLs* do passo 6.
4. Inicie o app (de dentro da pasta `mobile`):
   ```bash
   npx expo start
   ```
   Escaneie o QR code com o Expo Go (Android) ou com a Câmera (iOS). O celular e o computador precisam estar na mesma rede Wi-Fi. Se não estiverem, use `npx expo start --tunnel`.
5. Para instalar pacotes novos no app, use sempre `npx expo install <pacote>`, que escolhe a versão compatível com o SDK.

## 13. Testes automáticos

Na pasta raiz:

```bash
npm test             # compila e testa a detecção de notas e acordes (Node)
npm run test:py      # testa o backend: segurança, rotas, exercícios, chatbot, pagamentos (Python)
```

No app (dentro de `mobile/`):

```bash
npm run typecheck    # verifica os tipos do TypeScript
npx expo lint        # verifica o estilo do código
```

## 14. Antes de publicar (checklist)

- [ ] Preencher os campos `[PREENCHER]` em `FrontEnd/termos.html` e `FrontEnd/privacidade.html` (razão social, CNPJ, endereço, encarregado de dados, e-mails e hospedagem). Vale pedir a revisão de um advogado.
- [ ] Hospedar o servidor com **HTTPS** e configurar no `.env` do servidor:
  - `TRUST_PROXY=1`, se ele ficar atrás de um proxy ou CDN;
  - `PORT`, se a hospedagem não definir sozinha.
- [ ] Trocar o *Site URL* e as *Redirect URLs* do Supabase (passo 6) pelo domínio de produção.
- [ ] Trocar o provedor do assistente: o NVIDIA NIM gratuito não serve para produção.
- [ ] Pagamentos: configurar as chaves seguindo `BackEnd/.env.payments.example`, só no servidor. A `SUPABASE_SERVICE_ROLE_KEY` **nunca** vai para o Git, o site ou o app.
- [ ] Rodar `git status` antes de cada commit e conferir que nenhum `.env`, certificado ou chave aparece.
- [ ] Se alguma chave secreta já foi compartilhada (em chat, print, e-mail ou commit), **gerar uma nova** no painel do serviço e revogar a antiga.
- [ ] Ao mudar os Termos ou a Política, atualizar a versão (a mesma data) em `BackEnd/legal.py`, `FrontEnd/src/consent.ts` e `mobile/src/lib/legal.ts`, e rodar `npm run build`.

## 15. Problemas comuns

| Sintoma | Causa provável e solução |
| --- | --- |
| `python` não é reconhecido | Use `py BackEnd/server.py`, ou reinstale o Python marcando "Add to PATH". |
| Erro "Configure SUPABASE_URL e SUPABASE_ANON_KEY" | O `.env` não existe ou foi criado fora da pasta raiz (passo 4). |
| Erro de tabela ou função inexistente | Falta rodar alguma migration ou elas foram rodadas fora de ordem (passo 5). |
| O link do e-mail abre uma página errada | Revise as *Redirect URLs* (passo 6). |
| A tela não muda depois de editar um `.ts` | Rode `npm run build` e recarregue com `Ctrl + F5`. |
| O microfone não funciona | Abra por `http://localhost:8001` ou por `https://`, permita o microfone no navegador e feche outros programas que estejam usando ele. |
| "Muitas tentativas. Aguarde…" | É o limite de tentativas por segurança: espere alguns minutos. |
| O assistente diz que está indisponível | Falta a `NVIDIA_API_KEY`, a migration 12 ou a ingestão (passo 11). |
| O app não abre no Expo Go | Versão do Expo Go incompatível com o SDK 57, ou celular em outra rede (use `--tunnel`). |
| No app, a prática ou o pagamento dá erro de servidor | `EXPO_PUBLIC_API_URL` vazio, sem `https`, ou o túnel ou o servidor estão desligados (passo 12). |
