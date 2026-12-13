-- ROLLBACK of migration 006 (2026121400006_transaction_reads.sql). Owner-run only, never automatic.
-- Before running: redeploy an app build that does not call read_transaction_page / read_workspace_overview_v2
-- (any commit before the remediation slice 1–3 squash dc77319, e.g. 5ca52e8). See docs/OPERATIONS.md §5.
-- Removes 006's two read RPCs and index; restores save_financial_record exactly as migration 005 defined it.
-- No table, column or row is touched. Migrations 007/008 do not depend on 006 and stay.
-- Lost with it: the server-side Rp0 archive rule and the "omitted archived keeps the stored flag" fix (N1).
begin;
drop function public.read_workspace_overview_v2(uuid,date);
drop function public.read_transaction_page(uuid,date,date,jsonb,integer,jsonb);
drop index ledger.transaction_newest;

-- Copied verbatim from 2026121300005_shared_visibility.sql (create or replace keeps the existing grants).
create or replace function public.save_financial_record(w uuid, op uuid, entity text, p jsonb, expected_version integer default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; b jsonb; item uuid; a ledger.accounts; c ledger.categories; g ledger.savings_goals; v integer; outstanding numeric;
begin
  r := ledger.begin_operation(w,op,jsonb_build_object('action','save_record','entity',entity,'data',p,'version',expected_version));
  if r is not null then return r; end if;
  item := coalesce((p->>'id')::uuid,gen_random_uuid());
  if entity not in ('account','category','budget','goal') then raise exception 'Unknown entity' using errcode='22023'; end if;
  if expected_version is null or expected_version<0 then raise exception 'Version required' using errcode='22023'; end if;
  if entity='account' then
    select * into a from ledger.accounts where workspace_id=w and id=item;
    if coalesce(a.version,0)<>expected_version then raise exception 'Version conflict' using errcode='40001'; end if;
    b := to_jsonb(a);
    if p ? 'visible_to_partner' and jsonb_typeof(p->'visible_to_partner')<>'boolean' then
      raise exception 'Visibility must be true or false' using errcode='22023'; end if;
    if a.id is not null and exists(select 1 from ledger.account_postings where account_id=item)
      and (a.opening_balance<>ledger.money(p->'opening_balance',true,true) or a.opening_date<>(p->>'opening_date')::date) then
      raise exception 'Used opening is immutable' using errcode='23514'; end if;
    if (p->>'opening_date')::date>(now() at time zone 'Asia/Jakarta')::date then raise exception 'Future opening' using errcode='23514'; end if;
    insert into ledger.accounts(id,workspace_id,name,kind,opening_date,opening_balance,archived_at,visible_to_partner)
      values(item,w,p->>'name',p->>'kind',(p->>'opening_date')::date,ledger.money(p->'opening_balance',true,true),
        case when (p->>'archived')::boolean then now() end,coalesce((p->>'visible_to_partner')::boolean,a.visible_to_partner,false))
      on conflict(id) do update set name=excluded.name,kind=excluded.kind,opening_date=excluded.opening_date,
        opening_balance=excluded.opening_balance,archived_at=excluded.archived_at,visible_to_partner=excluded.visible_to_partner,
        version=ledger.accounts.version+1
      where ledger.accounts.workspace_id=w returning to_jsonb(ledger.accounts.*) into r;
  elsif entity='category' then
    select * into c from ledger.categories where workspace_id=w and id=item;
    if coalesce(c.version,0)<>expected_version then raise exception 'Version conflict' using errcode='40001'; end if;
    b := to_jsonb(c);
    if c.id is not null and c.kind<>p->>'kind' then raise exception 'Category kind is immutable' using errcode='23514'; end if;
    insert into ledger.categories(id,workspace_id,name,kind,archived_at) values(item,w,p->>'name',p->>'kind',case when (p->>'archived')::boolean then now() end)
      on conflict(id) do update set name=excluded.name,archived_at=excluded.archived_at,version=ledger.categories.version+1
      where ledger.categories.workspace_id=w returning to_jsonb(ledger.categories.*) into r;
  elsif entity='budget' then
    select to_jsonb(x),x.version into b,v from ledger.monthly_budgets x where workspace_id=w and id=item;
    if coalesce(v,0)<>expected_version then raise exception 'Version conflict' using errcode='40001'; end if;
    if not exists(select 1 from ledger.categories where workspace_id=w and id=(p->>'category_id')::uuid and kind='expense' and archived_at is null) then
      raise exception 'Invalid budget category' using errcode='23514'; end if;
    insert into ledger.monthly_budgets(id,workspace_id,category_id,month,amount)
      values(item,w,(p->>'category_id')::uuid,(p->>'month')::date,ledger.money(p->'amount',false,true))
      on conflict(id) do update set category_id=excluded.category_id,month=excluded.month,amount=excluded.amount,version=ledger.monthly_budgets.version+1
      where ledger.monthly_budgets.workspace_id=w returning to_jsonb(ledger.monthly_budgets.*) into r;
  else
    select * into g from ledger.savings_goals where workspace_id=w and id=item;
    if coalesce(g.version,0)<>expected_version then raise exception 'Version conflict' using errcode='40001'; end if;
    b := to_jsonb(g);
    select coalesce(sum(case when direction='reserve' then amount else -amount end),0) into outstanding
      from ledger.goal_contributions where workspace_id=w and goal_id=item;
    if (p->>'archived')::boolean and outstanding<>0 then
      raise exception 'Release reservations before archive' using errcode='23514'; end if;
    insert into ledger.savings_goals(id,workspace_id,name,target_amount,deadline,archived_at)
      values(item,w,p->>'name',ledger.money(p->'target_amount'),(p->>'deadline')::date,case when (p->>'archived')::boolean then now() end)
      on conflict(id) do update set name=excluded.name,target_amount=excluded.target_amount,deadline=excluded.deadline,
        archived_at=excluded.archived_at,version=ledger.savings_goals.version+1
      where ledger.savings_goals.workspace_id=w returning to_jsonb(ledger.savings_goals.*) into r;
  end if;
  if r is null then raise exception 'Record unavailable' using errcode='42501'; end if;
  return ledger.finish_operation(w,op,entity,item,b,r);
end $$;

commit;
