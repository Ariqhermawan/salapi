-- Server-sealed per-signer entropy for v4.2 commit/reveal draws. Only service
-- role can access it; ciphertext uses the existing WALLET_ENC_KEY AES-GCM key.
begin;

create table public.arisan_v42_draw_secrets (
  contract_id text not null check (contract_id ~ '^C[A-Z2-7]{55}$'),
  room_id bigint not null check (room_id between 1 and 4294967295),
  round integer not null check (round between 1 and 20),
  signer_wallet text not null check (signer_wallet ~ '^G[A-Z2-7]{55}$'),
  commitment text not null check (commitment ~ '^[0-9a-f]{64}$'),
  secret_cipher text not null check (length(secret_cipher) between 1 and 500),
  created_at timestamptz not null default now(),
  primary key (contract_id, room_id, round, signer_wallet)
);

alter table public.arisan_v42_draw_secrets enable row level security;
revoke all on public.arisan_v42_draw_secrets from public, anon, authenticated;
grant select, insert, delete on public.arisan_v42_draw_secrets to service_role;
drop policy if exists arisan_v42_draw_secrets_no_client_access on public.arisan_v42_draw_secrets;
create policy arisan_v42_draw_secrets_no_client_access on public.arisan_v42_draw_secrets as restrictive
  for all to anon, authenticated using (false) with check (false);

-- Insert once. Concurrent retries reuse the first pinned secret and commitment;
-- no caller can replace entropy after the on-chain commitment is visible.
create function public.arisan_v42_draw_secret_get_or_create(
  p_contract text,
  p_room bigint,
  p_round integer,
  p_signer text,
  p_commitment text,
  p_secret_cipher text
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare saved public.arisan_v42_draw_secrets;
begin
  if p_contract !~ '^C[A-Z2-7]{55}$' or p_room not between 1 and 4294967295
    or p_round not between 1 and 20 or p_signer !~ '^G[A-Z2-7]{55}$'
    or p_commitment !~ '^[0-9a-f]{64}$' or length(p_secret_cipher) not between 1 and 500 then
    raise exception 'Invalid draw-secret scope';
  end if;
  insert into public.arisan_v42_draw_secrets(contract_id,room_id,round,signer_wallet,commitment,secret_cipher)
    values(p_contract,p_room,p_round,p_signer,p_commitment,p_secret_cipher)
    on conflict(contract_id,room_id,round,signer_wallet) do nothing;
  select * into saved from public.arisan_v42_draw_secrets
    where contract_id=p_contract and room_id=p_room and round=p_round and signer_wallet=p_signer;
  if saved.contract_id is null then raise exception 'Draw secret unavailable'; end if;
  return jsonb_build_object('commitment',saved.commitment,'secret_cipher',saved.secret_cipher);
end $$;

revoke all on function public.arisan_v42_draw_secret_get_or_create(text,bigint,integer,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.arisan_v42_draw_secret_get_or_create(text,bigint,integer,text,text,text) to service_role;

-- Reuse the existing signed-envelope worker, but seed it only with verified
-- upfront watches on the separately configured v4.2 deployment. This keeps
-- multi-month prefunded rooms alive without widening the scheduled keeper.
create function public.arisan_v42_keepalive_claim(p_contract text,p_signer text,p_token uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.arisan_scheduled_keepalive; held public.arisan_operational_signer_leases;
begin
  if p_contract !~ '^C[A-Z2-7]{55}$' or p_signer !~ '^G[A-Z2-7]{55}$' or p_token is null then raise exception 'Invalid operational scope'; end if;
  perform pg_advisory_xact_lock(hashtextextended('arisan-keepalive:'||p_signer,0));
  select * into held from public.arisan_operational_signer_leases where signer_wallet=p_signer for update;
  if held.lease_until>now() then return null; end if;
  insert into public.arisan_scheduled_keepalive(contract_id,room_id)
    select contract_id,room_id from public.arisan_room_notification_watches
    where contract_id=p_contract and room_kind='upfront' and snapshot->>'status' in ('Open','Active')
    on conflict do nothing;
  select k.* into j from public.arisan_scheduled_keepalive k
    where k.contract_id=p_contract and (k.lease_until is null or k.lease_until<=now())
      and ((k.pending_hash is not null and (k.last_attempt_at is null or k.last_attempt_at<=now()-interval '10 minutes'))
        or (k.pending_hash is null and (k.last_confirmed_at is null or k.last_confirmed_at<=now()-interval '1 day')
          and (k.last_attempt_at is null or k.last_attempt_at<=now()-interval '6 hours')
          and exists(select 1 from public.arisan_room_notification_watches w where w.contract_id=k.contract_id and w.room_kind='upfront' and w.room_id=k.room_id and w.snapshot->>'status' in ('Open','Active'))))
    order by k.last_attempt_at nulls first,k.room_id limit 1 for update skip locked;
  if j.contract_id is null then return null; end if;
  insert into public.arisan_operational_signer_leases values(p_signer,p_token,now()+interval '5 minutes')
    on conflict(signer_wallet) do update set lease_token=excluded.lease_token,lease_until=excluded.lease_until;
  update public.arisan_scheduled_keepalive set lease_token=p_token,lease_until=now()+interval '5 minutes',last_attempt_at=now() where contract_id=j.contract_id and room_id=j.room_id returning * into j;
  return to_jsonb(j);
end $$;
revoke all on function public.arisan_v42_keepalive_claim(text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.arisan_v42_keepalive_claim(text,text,uuid) to service_role;
commit;
