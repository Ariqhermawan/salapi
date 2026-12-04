-- Report meeting conflicts as HTTP 409 to prevent PostgREST from retrying them as serialization failures.
create or replace function public.arisan_gathering_save(p_contract text,p_kind text,p_room bigint,p_host text,p_room_name text,p_members text[],p_expected_revision integer,p_mutation_id uuid,p_request_hash text,p_details jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare g public.arisan_gatherings; prior public.arisan_gathering_saves; result jsonb; notified integer := 0; start_time timestamptz;
begin
  if p_contract !~ '^C[A-Z2-7]{55}$' or p_kind not in ('upfront','installments','scheduled') or p_room not between 1 and 4294967295
    or p_host !~ '^G[A-Z2-7]{55}$' or cardinality(p_members) not between 1 and 20 or not (p_host = any(p_members))
    or exists (select 1 from unnest(p_members) m where m is null or m !~ '^G[A-Z2-7]{55}$')
    or cardinality(p_members) <> (select count(distinct m) from unnest(p_members) m) then raise exception 'Invalid verified room scope'; end if;
  -- Serialize this room before inspecting its revision. The mutation lock also
  -- protects retries reusing one UUID across two rooms from racing the receipt.
  perform pg_advisory_xact_lock(hashtextextended(p_host || ':' || p_mutation_id::text,0));
  perform pg_advisory_xact_lock(hashtextextended(p_contract || ':' || p_kind || ':' || p_room::text,0));
  select * into prior from public.arisan_gathering_saves where actor_wallet=p_host and mutation_id=p_mutation_id;
  if found then
    if prior.request_hash <> p_request_hash then raise exception using errcode='22023',message='Mutation ID already used for different details'; end if;
    return prior.result;
  end if;
  select * into g from public.arisan_gatherings where network='testnet' and contract_id=p_contract and room_kind=p_kind and room_id=p_room for update;
  if coalesce(g.revision,0) <> p_expected_revision then raise exception using errcode='PT409',message='Meeting changed. Refresh before saving'; end if;
  if g.id is not null and g.host_wallet <> p_host then raise exception 'Host changed. Refresh the room'; end if;
  if g.id is not null and g.details = p_details then
    result := jsonb_build_object('gathering',jsonb_build_object('id',g.id,'contractId',g.contract_id,'kind',g.room_kind,'roomId',g.room_id,'revision',g.revision,'updatedAt',g.updated_at)||g.details,'notifiedMembers',0);
    insert into public.arisan_gathering_saves values(p_host,p_mutation_id,p_request_hash,result,now());
    return result;
  end if;
  if g.id is not null and g.updated_at > now()-interval '30 seconds' then raise exception using errcode='P0001',message='Wait 30 seconds between meeting updates'; end if;
  start_time := nullif(p_details->>'startsAt','')::timestamptz;
  if start_time is not null and (start_time <= now() or start_time > now()+interval '366 days') then raise exception 'Invalid future meeting time'; end if;
  insert into public.arisan_gatherings(contract_id,room_kind,room_id,host_wallet,room_name,revision,details,starts_at)
    values(p_contract,p_kind,p_room,p_host,p_room_name,1,p_details,start_time)
    on conflict(network,contract_id,room_kind,room_id) do update set revision=public.arisan_gatherings.revision+1,details=excluded.details,starts_at=excluded.starts_at,room_name=excluded.room_name,updated_at=now()
    returning * into g;
  update public.arisan_gathering_reminders set cancelled=true where gathering_id=g.id and processed_at is null;
  if start_time is not null then
    insert into public.arisan_gathering_reminders(gathering_id,revision,offset_seconds,due_at)
      select g.id,g.revision,n,start_time-make_interval(secs=>n) from unnest(array[86400,3600]) n where start_time-make_interval(secs=>n)>now();
  end if;
  insert into public.arisan_member_notifications(contract_id,room_kind,room_id,wallet,event_key,event_type,room_name,title,body,gathering_revision,starts_at)
    select p_contract,p_kind,p_room,m,'meeting:'||g.revision::text,'meeting_updated',p_room_name,'Meeting details updated',
      'Your host updated the optional meeting for '||p_room_name||'. Open the room to review the latest details. This does not change funding or payout rules.',g.revision,g.starts_at from unnest(p_members) m
    on conflict(network,contract_id,room_kind,room_id,wallet,event_key) do nothing;
  get diagnostics notified = row_count;
  result := jsonb_build_object('gathering',jsonb_build_object('id',g.id,'contractId',g.contract_id,'kind',g.room_kind,'roomId',g.room_id,'revision',g.revision,'updatedAt',g.updated_at)||g.details,'notifiedMembers',notified);
  insert into public.arisan_gathering_saves values(p_host,p_mutation_id,p_request_hash,result,now());
  return result;
end $$;

create or replace function public.arisan_gathering_rsvp(p_gathering uuid,p_revision integer,p_wallet text,p_response text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare g public.arisan_gatherings;
begin
  select * into g from public.arisan_gatherings where id=p_gathering for update;
  if g.id is null or g.revision<>p_revision or g.starts_at is null or g.starts_at<=now() then raise exception using errcode='PT409',message='Meeting changed or has no future time. Refresh the room'; end if;
  insert into public.arisan_gathering_rsvps(gathering_id,revision,wallet,response) values(g.id,g.revision,p_wallet,p_response)
    on conflict(gathering_id,revision,wallet) do update set response=excluded.response,updated_at=now();
  return true;
end $$;
