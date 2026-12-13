begin;

-- REMEDIATION slice 4 (C1 budgets). Additive. R24: an unset budget is an absent row, so clearing a plan removes it.
-- The plan is not money movement; its last state stays in the audit before-value, and the operation is idempotent.
create function public.clear_budget(w uuid, op uuid, budget uuid, expected_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; b ledger.monthly_budgets;
begin
  r := ledger.begin_operation(w,op,jsonb_build_object('action','clear_budget','budget',budget,'version',expected_version));
  if r is not null then return r; end if;
  select * into b from ledger.monthly_budgets where workspace_id=w and id=budget;
  if b.id is null or expected_version is distinct from b.version then raise exception 'Version conflict' using errcode='40001'; end if;
  -- Archived categories keep their plans read-only, like save_financial_record refuses new ones.
  if exists(select 1 from ledger.categories where workspace_id=w and id=b.category_id and archived_at is not null) then
    raise exception 'Invalid budget category' using errcode='23514'; end if;
  delete from ledger.monthly_budgets where workspace_id=w and id=budget;
  -- A non-null result lets a retried operation return it instead of re-running.
  return ledger.finish_operation(w,op,'budget',budget,to_jsonb(b),
    jsonb_build_object('id',b.id,'workspace_id',w,'category_id',b.category_id,'month',b.month,'amount',null,'version',b.version+1,'cleared',true));
end $$;

revoke all on function public.clear_budget(uuid,uuid,uuid,integer) from public,anon;
grant execute on function public.clear_budget(uuid,uuid,uuid,integer) to authenticated;

commit;
