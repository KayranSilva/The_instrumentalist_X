-- Pagamentos reais do The Instrumentalist X.
-- Executar depois de 20261108000000_plans_and_simulated_payments.sql e
-- 20261108000100_cancel_subscription.sql.
-- Mantém simulated_payments para preservar o histórico legado.

begin;

alter table public.simulated_payments
  drop constraint if exists simulated_payments_payment_method_check,
  drop constraint if exists simulated_payments_status_check;

alter table public.simulated_payments
  add column if not exists provider text,
  add column if not exists provider_reference text,
  add column if not exists provider_payment_id text,
  add column if not exists pix_txid text,
  add column if not exists pix_copy_paste text,
  add column if not exists pix_qr_base64 text,
  add column if not exists expires_at timestamptz,
  add column if not exists paid_at timestamptz,
  add column if not exists updated_at timestamptz not null default timezone('utc', now());

alter table public.simulated_payments
  add constraint simulated_payments_payment_method_check
    check (payment_method in ('pix', 'credit_card', 'debit_card', 'account_money', 'free')),
  add constraint simulated_payments_status_check
    check (status in ('approved', 'rejected', 'pending', 'canceled', 'expired', 'refunded', 'charged_back')),
  add constraint simulated_payments_provider_check
    check (provider is null or provider in ('bb_pix', 'mercadopago'));

create unique index if not exists simulated_payments_provider_payment_id_uidx
  on public.simulated_payments(provider, provider_payment_id)
  where provider_payment_id is not null;
create unique index if not exists simulated_payments_pix_txid_uidx
  on public.simulated_payments(pix_txid)
  where pix_txid is not null;
create index if not exists simulated_payments_pending_idx
  on public.simulated_payments(status, created_at desc)
  where status = 'pending';

-- Cria/atualiza um único plano Individual mensal. Contratos antigos guardam snapshots.
do $$
declare
  v_plan_id uuid;
begin
  select id into v_plan_id
  from public.plans
  where lower(name) = lower('Individual') and billing_period = 'monthly'
  order by created_at asc
  limit 1;

  if v_plan_id is null then
    insert into public.plans
      (name, description, price, billing_period, duration_days, features, is_active, is_featured)
    values
      ('Individual', 'Acesso ao plano Individual por 30 dias. Renovação manual.',
       29.99, 'monthly', 30,
       '["Acesso ao plano Individual por 30 dias", "Renovação manual"]'::jsonb,
       true, true)
    returning id into v_plan_id;
  else
    update public.plans
    set name = 'Individual',
        description = 'Acesso ao plano Individual por 30 dias. Renovação manual.',
        price = 29.99,
        duration_days = 30,
        features = '["Acesso ao plano Individual por 30 dias", "Renovação manual"]'::jsonb,
        is_active = true,
        is_featured = true
    where id = v_plan_id;
  end if;

  update public.plans
  set is_active = false, is_featured = false
  where lower(name) = lower('Individual')
    and billing_period = 'monthly'
    and id <> v_plan_id;
end;
$$;

-- Criado pelo backend somente depois de validar o access token do aluno.
-- O preço e a vigência vêm da tabela plans, nunca do navegador.
create or replace function public.create_real_plan_purchase(
  p_user_id uuid,
  p_plan_id uuid,
  p_payment_method text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_plan public.plans%rowtype;
  v_subscription_id uuid;
  v_payment_id uuid;
  v_status text;
  v_method text := p_payment_method;
  v_start timestamptz;
  v_end timestamptz;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Operação não autorizada.' using errcode = '42501';
  end if;
  if p_user_id is null or not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'Usuário não encontrado.' using errcode = 'P0002';
  end if;
  if p_payment_method not in ('pix', 'credit_card', 'debit_card', 'free') then
    raise exception 'Forma de pagamento inválida.' using errcode = '22023';
  end if;

  select * into v_plan from public.plans where id = p_plan_id and is_active = true;
  if not found then
    raise exception 'Plano não encontrado ou indisponível.' using errcode = 'P0002';
  end if;

  if v_plan.price = 0 then
    if v_method <> 'free' then
      raise exception 'Plano gratuito não precisa de pagamento.' using errcode = '22023';
    end if;
    v_status := 'approved';
    v_start := now();
    v_end := v_start + make_interval(days => v_plan.duration_days);
  else
    if v_method = 'free' then
      raise exception 'Plano pago exige uma forma de pagamento.' using errcode = '22023';
    end if;
    v_status := 'pending';
  end if;

  insert into public.user_subscriptions (
    user_id, plan_id, plan_name_snapshot, amount_snapshot,
    billing_period_snapshot, duration_days_snapshot,
    status, start_date, end_date
  ) values (
    p_user_id, v_plan.id, v_plan.name, v_plan.price,
    v_plan.billing_period, v_plan.duration_days,
    case when v_status = 'approved' then 'active' else 'pending' end,
    v_start, v_end
  ) returning id into v_subscription_id;

  insert into public.simulated_payments (
    user_id, subscription_id, amount, payment_method, status, paid_at
  ) values (
    p_user_id, v_subscription_id, v_plan.price, v_method, v_status,
    case when v_status = 'approved' then now() else null end
  ) returning id into v_payment_id;

  return jsonb_build_object(
    'payment_id', v_payment_id,
    'subscription_id', v_subscription_id,
    'plan_id', v_plan.id,
    'plan_name', v_plan.name,
    'amount', v_plan.price,
    'billing_period', v_plan.billing_period,
    'duration_days', v_plan.duration_days,
    'payment_method', v_method,
    'payment_status', v_status,
    'subscription_status', case when v_status = 'approved' then 'active' else 'pending' end,
    'start_date', v_start,
    'end_date', v_end
  );
end;
$$;

-- Anexa identificadores/QR devolvidos pelo provedor a uma cobrança pendente.
create or replace function public.set_real_payment_provider_data(
  p_payment_id uuid,
  p_provider text,
  p_provider_reference text default null,
  p_provider_payment_id text default null,
  p_pix_txid text default null,
  p_pix_copy_paste text default null,
  p_pix_qr_base64 text default null,
  p_expires_at timestamptz default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Operação não autorizada.' using errcode = '42501';
  end if;
  if p_provider not in ('bb_pix', 'mercadopago') then
    raise exception 'Provedor inválido.' using errcode = '22023';
  end if;
  update public.simulated_payments
  set provider = p_provider,
      provider_reference = coalesce(p_provider_reference, provider_reference),
      provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id),
      pix_txid = coalesce(p_pix_txid, pix_txid),
      pix_copy_paste = coalesce(p_pix_copy_paste, pix_copy_paste),
      pix_qr_base64 = coalesce(p_pix_qr_base64, pix_qr_base64),
      expires_at = coalesce(p_expires_at, expires_at),
      updated_at = now()
  where id = p_payment_id and status = 'pending';
  get diagnostics v_count = row_count;
  return v_count = 1;
end;
$$;

-- Só é chamado pelo backend após consultar o recurso diretamente no BB/MP
-- e verificar referência, moeda e valor. Aprovação é idempotente.
create or replace function public.finalize_real_payment(
  p_payment_id uuid,
  p_status text,
  p_provider_payment_id text default null,
  p_payment_method text default null,
  p_paid_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.simulated_payments%rowtype;
  v_subscription public.user_subscriptions%rowtype;
  v_new_sub_status text;
  v_start timestamptz;
  v_end timestamptz;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Operação não autorizada.' using errcode = '42501';
  end if;
  if p_status not in ('approved', 'rejected', 'pending', 'canceled', 'expired', 'refunded', 'charged_back') then
    raise exception 'Status inválido.' using errcode = '22023';
  end if;
  if p_payment_method is not null and p_payment_method not in ('pix', 'credit_card', 'debit_card', 'account_money', 'free') then
    raise exception 'Forma de pagamento inválida.' using errcode = '22023';
  end if;

  select * into v_payment from public.simulated_payments where id = p_payment_id for update;
  if not found then
    raise exception 'Pagamento não encontrado.' using errcode = 'P0002';
  end if;

  -- Estados terminais não voltam a pendente nem mudam para outro resultado.
  if v_payment.status in ('approved', 'rejected', 'canceled', 'expired', 'refunded', 'charged_back')
     and p_status = 'pending' then
    return jsonb_build_object('payment_id', v_payment.id, 'payment_status', v_payment.status);
  end if;
  if v_payment.status = 'approved' and p_status not in ('approved', 'refunded', 'charged_back') then
    return jsonb_build_object('payment_id', v_payment.id, 'payment_status', v_payment.status);
  end if;

  update public.simulated_payments
  set status = p_status,
      provider_payment_id = coalesce(p_provider_payment_id, provider_payment_id),
      payment_method = coalesce(p_payment_method, payment_method),
      paid_at = case when p_status = 'approved' then coalesce(p_paid_at, paid_at, now()) else paid_at end,
      updated_at = now()
  where id = p_payment_id;

  select * into v_subscription from public.user_subscriptions where id = v_payment.subscription_id for update;
  if p_status = 'approved' then
    if v_subscription.status <> 'active' then
      select greatest(now(), coalesce(max(end_date), now()))
        into v_start
      from public.user_subscriptions
      where user_id = v_subscription.user_id
        and id <> v_subscription.id
        and status = 'active'
        and end_date > now();
      v_end := v_start + make_interval(days => v_subscription.duration_days_snapshot);
      update public.user_subscriptions
      set status = 'active', start_date = v_start, end_date = v_end
      where id = v_subscription.id;
    end if;
  elsif p_status in ('rejected', 'canceled', 'expired', 'refunded', 'charged_back')
        and v_subscription.status = 'pending' then
    v_new_sub_status := case
      when p_status = 'expired' then 'expired'
      when p_status = 'canceled' then 'canceled'
      else 'failed'
    end;
    update public.user_subscriptions set status = v_new_sub_status where id = v_subscription.id;
  elsif p_status in ('refunded', 'charged_back') and v_subscription.status = 'active' then
    update public.user_subscriptions
    set status = 'canceled', end_date = greatest(now(), start_date + interval '1 second')
    where id = v_subscription.id;
  end if;

  return jsonb_build_object(
    'payment_id', p_payment_id,
    'payment_status', p_status,
    'subscription_id', v_subscription.id,
    'subscription_status', (select status from public.user_subscriptions where id = v_subscription.id)
  );
end;
$$;

-- Corrige a mensagem histórica: o fluxo novo não é mais simulado.
create or replace function public.cancel_subscription(p_subscription_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_sub public.user_subscriptions%rowtype;
  v_end_date timestamptz;
begin
  if v_user is null then
    raise exception 'Faça login para cancelar uma assinatura.' using errcode = '28000';
  end if;
  select * into v_sub
  from public.user_subscriptions
  where id = p_subscription_id and user_id = v_user
  for update;
  if not found then
    raise exception 'Assinatura não encontrada.' using errcode = 'P0002';
  end if;
  if v_sub.status = 'canceled' then
    raise exception 'Esta assinatura já foi cancelada.' using errcode = '22023';
  end if;
  if v_sub.status = 'active' and v_sub.end_date <= now() then
    raise exception 'Esta assinatura já expirou e não pode ser cancelada.' using errcode = '22023';
  end if;
  if v_sub.status not in ('active', 'pending') then
    raise exception 'Só é possível cancelar assinaturas ativas ou pendentes.' using errcode = '22023';
  end if;
  v_end_date := v_sub.end_date;
  if v_sub.status = 'active' then
    v_end_date := greatest(now(), v_sub.start_date + interval '1 second');
  end if;
  update public.user_subscriptions
  set status = 'canceled', end_date = v_end_date
  where id = v_sub.id;
  update public.simulated_payments
  set status = 'canceled', updated_at = now()
  where subscription_id = v_sub.id and status = 'pending';
  return jsonb_build_object(
    'subscription_id', v_sub.id,
    'plan_name', v_sub.plan_name_snapshot,
    'previous_status', v_sub.status,
    'subscription_status', 'canceled',
    'start_date', v_sub.start_date,
    'end_date', v_end_date,
    'simulated', false
  );
end;
$$;

-- Impede que clientes continuem chamando diretamente o antigo simulador.
revoke execute on function public.simulate_plan_purchase(uuid, text, text) from public, anon, authenticated;
revoke all on function public.create_real_plan_purchase(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.set_real_payment_provider_data(uuid, text, text, text, text, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.finalize_real_payment(uuid, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.create_real_plan_purchase(uuid, uuid, text) to service_role;
grant execute on function public.set_real_payment_provider_data(uuid, text, text, text, text, text, text, timestamptz) to service_role;
grant execute on function public.finalize_real_payment(uuid, text, text, text, timestamptz) to service_role;

commit;
