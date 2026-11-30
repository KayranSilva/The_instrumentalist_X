-- LGPD: registro de consentimento e direitos do titular (art. 8º e art. 18).
-- Aplicar depois de todas as migrations anteriores.

-- ============================================================
-- 1. Aceite dos Termos de Uso e da Política de Privacidade
-- ============================================================
-- Guarda QUAL versão foi aceita e QUANDO (o controlador precisa provar o
-- consentimento, art. 8º §2º). Não há update/delete pelo usuário: o
-- histórico só some junto com a conta.

create table if not exists public.user_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document text not null check (document in ('terms', 'privacy')),
  version text not null check (char_length(version) between 1 and 40),
  source text not null default 'web' check (source in ('web', 'mobile', 'signup')),
  accepted_at timestamptz not null default timezone('utc', now()),
  unique (user_id, document, version)
);

alter table public.user_consents enable row level security;

drop policy if exists "Users view their consents" on public.user_consents;
create policy "Users view their consents"
on public.user_consents for select to authenticated
using (user_id = auth.uid());

drop policy if exists "Users record their consents" on public.user_consents;
create policy "Users record their consents"
on public.user_consents for insert to authenticated
with check (user_id = auth.uid());

revoke all on public.user_consents from anon;
grant select, insert on public.user_consents to authenticated;

-- O cadastro envia terms_version nos metadados: registra o aceite junto
-- com a criação da conta (site e app).
create or replace function public.record_signup_consent()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_version text := nullif(btrim(new.raw_user_meta_data ->> 'terms_version'), '');
begin
  if v_version is not null and char_length(v_version) <= 40 then
    insert into public.user_consents (user_id, document, version, source)
    values (new.id, 'terms', v_version, 'signup'), (new.id, 'privacy', v_version, 'signup')
    on conflict (user_id, document, version) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_consent on auth.users;
create trigger on_auth_user_consent
after insert on auth.users
for each row execute function public.record_signup_consent();

-- ============================================================
-- 2. Acesso e portabilidade: exportar os próprios dados
-- ============================================================

create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'profile', (select to_jsonb(p) - 'id' from public.profiles p where p.id = v_user),
    'instruments', coalesce((
      select jsonb_agg(jsonb_build_object('instrument', i.name, 'is_primary', pi.is_primary, 'since', pi.created_at))
      from public.profile_instruments pi join public.instruments i on i.id = pi.instrument_id
      where pi.profile_id = v_user), '[]'::jsonb),
    'completed_contents', coalesce((
      select jsonb_agg(jsonb_build_object('content', c.title, 'completed_at', cc.completed_at) order by cc.completed_at)
      from public.content_completions cc join public.content_items c on c.id = cc.content_item_id
      where cc.user_id = v_user), '[]'::jsonb),
    'practice_sessions', coalesce((
      select jsonb_agg(to_jsonb(s) - 'user_id') from public.practice_sessions s where s.user_id = v_user), '[]'::jsonb),
    'practice_xp', coalesce((
      select jsonb_agg(to_jsonb(a) - 'user_id') from public.practice_xp_awards a where a.user_id = v_user), '[]'::jsonb),
    'xp_events', coalesce((
      select jsonb_agg(to_jsonb(e) - 'user_id') from public.xp_events e where e.user_id = v_user), '[]'::jsonb),
    'badges', coalesce((
      select jsonb_agg(jsonb_build_object('badge', b.name, 'unlocked_at', pb.unlocked_at))
      from public.profile_badges pb join public.badges b on b.id = pb.badge_id
      where pb.profile_id = v_user), '[]'::jsonb),
    'community', jsonb_build_object(
      'posts', coalesce((select jsonb_agg(to_jsonb(x) - 'author_id') from public.community_posts x where x.author_id = v_user), '[]'::jsonb),
      'comments', coalesce((select jsonb_agg(to_jsonb(x) - 'author_id') from public.community_comments x where x.author_id = v_user), '[]'::jsonb),
      'likes', coalesce((select jsonb_agg(to_jsonb(x) - 'user_id') from public.community_likes x where x.user_id = v_user), '[]'::jsonb),
      'following', coalesce((
        select jsonb_agg(jsonb_build_object('name', p.display_name, 'since', f.created_at))
        from public.community_follows f join public.profiles p on p.id = f.following_id
        where f.follower_id = v_user), '[]'::jsonb),
      'followers_count', (select count(*) from public.community_follows f where f.following_id = v_user),
      'groups_owned', coalesce((select jsonb_agg(to_jsonb(x) - 'owner_id') from public.community_groups x where x.owner_id = v_user), '[]'::jsonb),
      'group_memberships', coalesce((
        select jsonb_agg(jsonb_build_object('group', g.name, 'joined_at', m.joined_at))
        from public.community_group_members m join public.community_groups g on g.id = m.group_id
        where m.user_id = v_user), '[]'::jsonb),
      'group_messages', coalesce((select jsonb_agg(to_jsonb(x) - 'author_id') from public.community_group_posts x where x.author_id = v_user), '[]'::jsonb),
      'announcements', coalesce((select jsonb_agg(to_jsonb(x) - 'author_id') from public.community_announcements x where x.author_id = v_user), '[]'::jsonb)
    ),
    'subscriptions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'plan', s.plan_name_snapshot, 'amount', s.amount_snapshot, 'status', s.status,
        'start_date', s.start_date, 'end_date', s.end_date, 'created_at', s.created_at))
      from public.user_subscriptions s where s.user_id = v_user), '[]'::jsonb),
    'payments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'amount', sp.amount, 'method', sp.payment_method, 'status', sp.status, 'created_at', sp.created_at))
      from public.simulated_payments sp where sp.user_id = v_user), '[]'::jsonb),
    'consents', coalesce((
      select jsonb_agg(jsonb_build_object('document', uc.document, 'version', uc.version, 'source', uc.source, 'accepted_at', uc.accepted_at)
        order by uc.accepted_at)
      from public.user_consents uc where uc.user_id = v_user), '[]'::jsonb),
    'assistant_usage', (select to_jsonb(cu) - 'user_id' from public.chat_usage cu where cu.user_id = v_user)
  );
end;
$$;

revoke execute on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

-- ============================================================
-- 3. Eliminação: excluir a própria conta
-- ============================================================
-- Apaga o usuário do Supabase Auth; as tabelas ligadas a profiles usam
-- "on delete cascade" e somem junto. Conteúdos publicados por professores
-- continuam no catálogo sem autor (author_id "on delete set null").

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer set search_path = public, auth
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  -- simulated_payments.subscription_id usa "on delete restrict": apaga os
  -- pagamentos antes das assinaturas para a cascata não falhar.
  delete from public.simulated_payments where user_id = v_user;
  delete from public.user_subscriptions where user_id = v_user;
  delete from auth.users where id = v_user;
end;
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ============================================================
-- 4. Endurecimento: só links http(s) em campos exibidos como link
-- ============================================================
-- O site e o app já validam, mas alguém poderia gravar direto pela API
-- um link "javascript:". NOT VALID: não quebra linhas antigas, vale para
-- tudo que for gravado daqui em diante.

alter table public.community_posts drop constraint if exists community_posts_music_url_http;
alter table public.community_posts
  add constraint community_posts_music_url_http
  check (music_url is null or music_url ~* '^https?://') not valid;

alter table public.profiles drop constraint if exists profiles_avatar_url_https;
alter table public.profiles
  add constraint profiles_avatar_url_https
  check (avatar_url is null or (avatar_url ~* '^https://' and char_length(avatar_url) <= 500)) not valid;
