-- The Instrumentalist X — Chatbot (beta): base de conhecimento (RAG) e limite de uso.
-- Executar depois de 20261128000000_lesson_exercises_chords.sql.
--
-- * rag_sources / rag_chunks: trechos das fontes com o vetor (embedding) de 1024 dimensões
--   gerado pela API do NVIDIA NIM (nvidia/nemotron-3.5-embed-1b). Alunos logados só leem;
--   só administradores gravam (a ingestão roda com o token de um admin, nunca com service_role).
-- * match_rag_chunks: busca por similaridade de cosseno, filtrando por domínio.
-- * chat_usage / consume_chat_quota: limite de mensagens por aluno (por dia e por minuto).
--   O aluno não acessa a tabela; o contador só muda pela função, sempre para o próprio usuário.

begin;

create extension if not exists vector with schema extensions;

-- ---------------------------------------------------------------------
-- Fontes e trechos
-- ---------------------------------------------------------------------

create table if not exists public.rag_sources (
  id text primary key check (id ~ '^[a-z0-9-]{1,80}$'),
  titulo text not null check (char_length(titulo) between 1 and 300),
  autor text not null default '' check (char_length(autor) <= 300),
  dominio text not null check (dominio in ('plataforma', 'musica')),
  indexed_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.rag_chunks (
  id bigint generated always as identity primary key,
  source_id text not null references public.rag_sources(id) on delete cascade,
  dominio text not null check (dominio in ('plataforma', 'musica')),
  page integer check (page is null or page > 0),
  section text check (section is null or char_length(section) <= 300),
  chunk_index integer not null check (chunk_index >= 0),
  content text not null check (char_length(content) between 1 and 4000),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  embedding extensions.vector(1024) not null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint rag_chunks_source_chunk_key unique (source_id, chunk_index)
);

create index if not exists rag_chunks_dominio_idx on public.rag_chunks (dominio);
create index if not exists rag_chunks_embedding_idx
  on public.rag_chunks using hnsw (embedding extensions.vector_cosine_ops);

alter table public.rag_sources enable row level security;
alter table public.rag_chunks enable row level security;

drop policy if exists "Authenticated read rag sources" on public.rag_sources;
create policy "Authenticated read rag sources"
on public.rag_sources for select to authenticated using (true);

drop policy if exists "Admins write rag sources" on public.rag_sources;
create policy "Admins write rag sources"
on public.rag_sources for all to authenticated
using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Authenticated read rag chunks" on public.rag_chunks;
create policy "Authenticated read rag chunks"
on public.rag_chunks for select to authenticated using (true);

drop policy if exists "Admins write rag chunks" on public.rag_chunks;
create policy "Admins write rag chunks"
on public.rag_chunks for all to authenticated
using (public.is_admin()) with check (public.is_admin());

revoke all on public.rag_sources, public.rag_chunks from anon;
grant select on public.rag_sources, public.rag_chunks to authenticated;
grant insert, update, delete on public.rag_sources, public.rag_chunks to authenticated;

-- Busca dos trechos mais parecidos com a pergunta. security invoker: respeita o RLS de quem chama.
create or replace function public.match_rag_chunks(
  query_embedding extensions.vector(1024),
  p_dominios text[] default array['plataforma', 'musica'],
  match_count integer default 20
)
returns table (
  id bigint,
  source_id text,
  titulo text,
  autor text,
  dominio text,
  page integer,
  section text,
  content text,
  similarity double precision
)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select c.id, c.source_id, s.titulo, s.autor, c.dominio, c.page, c.section, c.content,
         1 - (c.embedding <=> query_embedding) as similarity
    from public.rag_chunks c
    join public.rag_sources s on s.id = c.source_id
   where c.dominio = any (coalesce(p_dominios, array['plataforma', 'musica']))
   order by c.embedding <=> query_embedding
   limit least(greatest(coalesce(match_count, 20), 1), 30);
$$;

revoke all on function public.match_rag_chunks(extensions.vector, text[], integer) from public, anon;
grant execute on function public.match_rag_chunks(extensions.vector, text[], integer) to authenticated;

-- ---------------------------------------------------------------------
-- Limite de uso do chatbot
-- ---------------------------------------------------------------------

create table if not exists public.chat_usage (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  day date not null,
  day_count integer not null default 0 check (day_count >= 0),
  minute_window timestamptz not null,
  minute_count integer not null default 0 check (minute_count >= 0)
);

-- RLS ligado e nenhuma policy: ninguém lê ou grava direto pela API; só a função abaixo.
alter table public.chat_usage enable row level security;
revoke all on public.chat_usage from anon, authenticated;

create or replace function public.consume_chat_quota(p_daily integer, p_per_minute integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_minute timestamptz := date_trunc('minute', now());
  v_daily integer := least(greatest(coalesce(p_daily, 20), 1), 200);
  v_per_minute integer := least(greatest(coalesce(p_per_minute, 5), 1), 30);
  v_row public.chat_usage%rowtype;
begin
  if v_user is null then
    raise exception 'Sessão inválida.' using errcode = '28000';
  end if;

  insert into public.chat_usage (user_id, day, day_count, minute_window, minute_count)
  values (v_user, v_today, 0, v_minute, 0)
  on conflict (user_id) do nothing;

  select * into v_row from public.chat_usage where user_id = v_user for update;

  if v_row.day <> v_today then
    v_row.day := v_today;
    v_row.day_count := 0;
  end if;
  if v_row.minute_window <> v_minute then
    v_row.minute_window := v_minute;
    v_row.minute_count := 0;
  end if;

  if v_row.day_count >= v_daily then
    update public.chat_usage set day = v_row.day, day_count = v_row.day_count,
           minute_window = v_row.minute_window, minute_count = v_row.minute_count
     where user_id = v_user;
    return jsonb_build_object('allowed', false, 'reason', 'daily', 'remaining', 0);
  end if;
  if v_row.minute_count >= v_per_minute then
    update public.chat_usage set day = v_row.day, day_count = v_row.day_count,
           minute_window = v_row.minute_window, minute_count = v_row.minute_count
     where user_id = v_user;
    return jsonb_build_object('allowed', false, 'reason', 'minute', 'remaining', v_daily - v_row.day_count);
  end if;

  update public.chat_usage
     set day = v_row.day,
         day_count = v_row.day_count + 1,
         minute_window = v_row.minute_window,
         minute_count = v_row.minute_count + 1
   where user_id = v_user;

  return jsonb_build_object('allowed', true, 'reason', null, 'remaining', v_daily - v_row.day_count - 1);
end;
$$;

revoke all on function public.consume_chat_quota(integer, integer) from public, anon;
grant execute on function public.consume_chat_quota(integer, integer) to authenticated;

commit;
