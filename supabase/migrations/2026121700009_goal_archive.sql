begin;

-- REMEDIATION slice 7 (M08 goals). Replaces two functions; no table or row changes. Grants carry over with create or replace.

-- N1 goal branch: an omitted archived flag keeps the stored value; archived_at is set only on false→true and kept on
-- later saves, exactly like the account/category branches in 006. Everything else is unchanged from 006.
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
        case when not p ? 'archived' then a.archived_at when (p->>'archived')::boolean then coalesce(a.archived_at,now()) end,coalesce((p->>'visible_to_partner')::boolean,a.visible_to_partner,false))
      on conflict(id) do update set name=excluded.name,kind=excluded.kind,opening_date=excluded.opening_date,
        opening_balance=excluded.opening_balance,archived_at=excluded.archived_at,visible_to_partner=excluded.visible_to_partner,
        version=ledger.accounts.version+1
      where ledger.accounts.workspace_id=w returning to_jsonb(ledger.accounts.*) into r;
    -- C9: archive only at exactly Rp0. Checked after the upsert so a changed opening counts; raising rolls the save back.
    -- begin_operation holds the workspace lock, so no posting can land between this check and commit.
    if a.archived_at is null and (r->>'archived_at') is not null and ledger.balance(w,item,(now() at time zone 'Asia/Jakarta')::date)<>0 then
      raise exception 'Archive needs a zero balance' using errcode='23514'; end if;
  elsif entity='category' then
    select * into c from ledger.categories where workspace_id=w and id=item;
    if coalesce(c.version,0)<>expected_version then raise exception 'Version conflict' using errcode='40001'; end if;
    b := to_jsonb(c);
    if c.id is not null and c.kind<>p->>'kind' then raise exception 'Category kind is immutable' using errcode='23514'; end if;
    insert into ledger.categories(id,workspace_id,name,kind,archived_at) values(item,w,p->>'name',p->>'kind',
        case when not p ? 'archived' then c.archived_at when (p->>'archived')::boolean then coalesce(c.archived_at,now()) end)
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
      values(item,w,p->>'name',ledger.money(p->'target_amount'),(p->>'deadline')::date,
        case when not p ? 'archived' then g.archived_at when (p->>'archived')::boolean then coalesce(g.archived_at,now()) end)
      on conflict(id) do update set name=excluded.name,target_amount=excluded.target_amount,deadline=excluded.deadline,
        archived_at=excluded.archived_at,version=ledger.savings_goals.version+1
      where ledger.savings_goals.workspace_id=w returning to_jsonb(ledger.savings_goals.*) into r;
  end if;
  if r is null then raise exception 'Record unavailable' using errcode='42501'; end if;
  return ledger.finish_operation(w,op,entity,item,b,r);
end $$;

-- M08: goals also list their outstanding reservation per account (pools). Otherwise unchanged from 002.
create or replace function public.read_workspace(w uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not ledger.is_member(w) then raise exception 'Access denied' using errcode='42501'; end if;
  r := jsonb_build_object(
    'workspace',(select to_jsonb(x) from ledger.workspaces x where id=w),
    'members',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from ledger.workspace_members x where workspace_id=w),
    'accounts',(select coalesce(jsonb_agg(to_jsonb(x) || jsonb_build_object(
      'balance',ledger.balance(w,x.id,(now() at time zone 'Asia/Jakarta')::date),
      'reserved',ledger.reserved(w,x.id),
      'shortfall',greatest(ledger.reserved(w,x.id)-greatest(ledger.balance(w,x.id,(now() at time zone 'Asia/Jakarta')::date),0),0))),'[]')
      from ledger.accounts x where workspace_id=w),
    'categories',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from ledger.categories x where workspace_id=w),
    'budgets',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from ledger.monthly_budgets x where workspace_id=w),
    'goals',(select coalesce(jsonb_agg(to_jsonb(x) || jsonb_build_object('reserved',
      (select coalesce(sum(case when direction='reserve' then amount else -amount end),0) from ledger.goal_contributions where workspace_id=w and goal_id=x.id),
      -- M08: outstanding reservation per account, so a release names a real pool and underfunding links to its accounts.
      'pools',(select coalesce(jsonb_agg(jsonb_build_object('account_id',account_id,'reserved',amount) order by account_id),'[]') from
        (select account_id,sum(case when direction='reserve' then amount else -amount end) amount from ledger.goal_contributions
          where workspace_id=w and goal_id=x.id group by account_id having sum(case when direction='reserve' then amount else -amount end)>0) pool))),'[]')
      from ledger.savings_goals x where workspace_id=w));
  return ledger.exact_json(r);
end $$;

commit;
