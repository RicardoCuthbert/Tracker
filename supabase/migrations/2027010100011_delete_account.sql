begin;

-- Owner report 2027-01-01. Additive. R38: an account added by mistake and never used can be deleted; its last state stays in
-- the audit before-value. The foreign keys on account_postings (voided entries included) and goal_contributions refuse a
-- used account with 23503, so recorded history can never be deleted here.
create function public.delete_account(w uuid, op uuid, account uuid, expected_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; a ledger.accounts;
begin
  r := ledger.begin_operation(w,op,jsonb_build_object('action','delete_account','account',account,'version',expected_version));
  if r is not null then return r; end if;
  select * into a from ledger.accounts where workspace_id=w and id=account;
  if a.id is null or expected_version is distinct from a.version then raise exception 'Version conflict' using errcode='40001'; end if;
  delete from ledger.accounts where workspace_id=w and id=account;
  return ledger.finish_operation(w,op,'account',account,to_jsonb(a),
    jsonb_build_object('id',a.id,'workspace_id',w,'version',a.version+1,'deleted',true));
end $$;

revoke all on function public.delete_account(uuid,uuid,uuid,integer) from public,anon;
grant execute on function public.delete_account(uuid,uuid,uuid,integer) to authenticated;

commit;
