begin;

-- REMEDIATION slice 5 (C3, D11). Additive, read-only RPCs; writes keep using save_transaction.

-- C3: how much of one expense can still be refunded (save_transaction enforces the same cumulative cap).
create function public.read_refundable(w uuid, expense uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t ledger.transactions; refunded numeric;
begin
  if not ledger.is_member(w) then raise exception 'Access denied' using errcode='42501'; end if;
  -- SV11: a shared workspace is read only through read_shared_view.
  if exists(select 1 from ledger.workspaces where id=w and kind='shared') then raise exception 'Access denied' using errcode='42501'; end if;
  select * into t from ledger.transactions where workspace_id=w and id=expense and kind='expense';
  if t.id is null then raise exception 'Not an expense' using errcode='22023'; end if;
  select coalesce(sum(amount),0) into refunded from ledger.transactions
    where workspace_id=w and original_expense_id=expense and kind='refund' and voided_at is null;
  return ledger.exact_json(jsonb_build_object('id',t.id,'workspace_id',w,'amount',t.amount,'economic_date',t.economic_date,
    'voided',t.voided_at is not null,'refunded',refunded,'remaining',t.amount-refunded));
end $$;

-- D11: one record's audit trail, oldest first, 50 per page after `after_id`.
create function public.read_record_history(w uuid, entity text, item uuid, after_id bigint default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not ledger.is_member(w) then raise exception 'Access denied' using errcode='42501'; end if;
  if exists(select 1 from ledger.workspaces where id=w and kind='shared') then raise exception 'Access denied' using errcode='42501'; end if;
  if entity is null or item is null or after_id is null or after_id<0 then raise exception 'Invalid history request' using errcode='22023'; end if;
  return ledger.exact_json((select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') from
    (select a.id,a.workspace_id,a.actor_id,a.entity,a.entity_id,a.before_value,a.after_value,a.created_at from ledger.audit_events a
      where a.workspace_id=w and a.entity=read_record_history.entity and a.entity_id=item and a.id>after_id order by a.id limit 50) x));
end $$;

revoke all on function public.read_refundable(uuid,uuid),public.read_record_history(uuid,text,uuid,bigint) from public,anon;
grant execute on function public.read_refundable(uuid,uuid),public.read_record_history(uuid,text,uuid,bigint) to authenticated;

commit;
