begin;

-- SHARED_VISIBILITY.md SV1–SV12. Additive only: no rows are deleted or rewritten.
-- Legacy shared-workspace financial rows stay in place (SV11); they are no longer written or monitored.

-- SV1: owner-controlled flag, personal accounts only, default private.
alter table ledger.accounts add column visible_to_partner boolean not null default false;

create function ledger.check_account_visibility() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.visible_to_partner and not exists(select 1 from ledger.workspaces where id=new.workspace_id and kind='personal') then
    raise exception 'Only personal accounts can be shown to a partner' using errcode='23514';
  end if;
  return new;
end $$;
create trigger account_visibility before insert or update of visible_to_partner,workspace_id on ledger.accounts
  for each row execute function ledger.check_account_visibility();

-- SV2: every financial write RPC enters through this function; invite/accept use assert_access only.
create or replace function ledger.begin_operation(w uuid, op uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare previous ledger.mutation_operations;
begin
  perform ledger.assert_access(w);
  if exists(select 1 from ledger.workspaces where id=w and kind='shared') then
    raise exception 'Shared workspace is read-only' using errcode='42501';
  end if;
  if op is null or p is null then raise exception 'Operation and payload required' using errcode='22023'; end if;
  select * into previous from ledger.mutation_operations where workspace_id=w and actor_id=auth.uid() and operation_id=op;
  if found then
    if previous.payload<>p then raise exception 'Operation payload conflict' using errcode='40001'; end if;
    return previous.result;
  end if;
  insert into ledger.mutation_operations(workspace_id,actor_id,operation_id,payload) values(w,auth.uid(),op,p);
  return null;
end $$;

-- Unchanged from 002 except the account branch: visible_to_partner (omitted key keeps the stored value).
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

-- SV10: one operation, 2–5 income rows in distinct accounts, same date/category/description, parts sum to the total.
-- Checks mirror save_transaction's income path; check_event re-validates every row at commit.
create function public.save_split_income(w uuid, op uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; part jsonb; n bigint; parts_sum numeric := 0; item uuid; a uuid; row_value jsonb; created jsonb := '[]';
  d date := coalesce((p->>'economic_date')::date,(now() at time zone 'Asia/Jakarta')::date); cat uuid := (p->>'category_id')::uuid;
begin
  r := ledger.begin_operation(w,op,jsonb_build_object('action','save_split_income','data',p));
  if r is not null then return r; end if;
  if jsonb_typeof(p->'parts')<>'array' or jsonb_array_length(p->'parts') not between 2 and 5 then
    raise exception 'Two to five parts required' using errcode='22023'; end if;
  if (select count(distinct (x->>'account_id')::uuid) from jsonb_array_elements(p->'parts') x)<>jsonb_array_length(p->'parts') then
    raise exception 'Each part needs a different account' using errcode='23514'; end if;
  if d>(now() at time zone 'Asia/Jakarta')::date then raise exception 'Future transaction' using errcode='23514'; end if;
  if not exists(select 1 from ledger.categories where workspace_id=w and id=cat and kind='income' and archived_at is null) then
    raise exception 'Category unavailable' using errcode='23514'; end if;
  for part in select value from jsonb_array_elements(p->'parts') loop
    n := ledger.money(part->'amount');
    parts_sum := parts_sum+n;
    a := (part->>'account_id')::uuid;
    if not exists(select 1 from ledger.accounts where workspace_id=w and id=a and archived_at is null and opening_date<=d) then
      raise exception 'Account unavailable for date' using errcode='23514'; end if;
    item := coalesce((part->>'id')::uuid,gen_random_uuid());
    insert into ledger.transactions(id,workspace_id,kind,amount,economic_date,category_id,description,created_by)
      values(item,w,'income',n,d,cat,coalesce(p->>'description',''),auth.uid()) returning to_jsonb(ledger.transactions.*) into row_value;
    insert into ledger.account_postings(workspace_id,transaction_id,account_id,amount) values(w,item,a,n);
    created := created || jsonb_build_array(ledger.finish_operation(w,op,'transaction',item,null,row_value || jsonb_build_object('account_id',a)));
  end loop;
  if parts_sum<>ledger.money(p->'total') then raise exception 'Parts must add up to the total' using errcode='23514'; end if;
  update ledger.mutation_operations set result=created where workspace_id=w and actor_id=auth.uid() and operation_id=op;
  return created;
end $$;

-- SV3–SV9, §5: curated monitor of active members' visible accounts. Access only through this RPC; no RLS widening.
-- Output carries no account, workspace, transaction or operation IDs.
create function public.read_shared_view(w uuid, month_start date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Jakarta')::date; until_date date; as_of date;
  m record; member jsonb; members jsonb := '[]';
begin
  if not ledger.is_member(w) or not exists(select 1 from ledger.workspaces where id=w and kind='shared') then
    raise exception 'Access denied' using errcode='42501'; end if;
  if month_start is null or extract(day from month_start)<>1 then raise exception 'Month start required' using errcode='22023'; end if;
  until_date := (month_start+interval '1 month')::date;
  as_of := case when month_start>today then null else least(until_date-1,today) end;
  for m in select wm.user_id=auth.uid() is_self, p.id personal
    from ledger.workspace_members wm join ledger.workspaces p on p.kind='personal' and p.owner_user_id=wm.user_id
    where wm.workspace_id=w and wm.revoked_at is null order by wm.user_id<>auth.uid(),wm.joined_at,wm.user_id loop
    with v as (select id,name,kind,opening_date,opening_balance from ledger.accounts where workspace_id=m.personal and visible_to_partner),
    e as (select t.id,t.economic_date,t.created_at,t.kind,t.amount,t.description,t.voided_at is not null voided,
        case when t.kind='refund' then oc.name else c.name end category,
        (select v.name from ledger.account_postings ap join v on v.id=ap.account_id where ap.transaction_id=t.id and ap.amount<0) out_name,
        (select v.name from ledger.account_postings ap join v on v.id=ap.account_id where ap.transaction_id=t.id and ap.amount>0) in_name
      from ledger.transactions t
      left join ledger.categories c on c.id=t.category_id
      left join ledger.transactions o on o.id=t.original_expense_id
      left join ledger.categories oc on oc.id=o.category_id
      where t.workspace_id=m.personal and t.economic_date>=month_start and t.economic_date<until_date
        and exists(select 1 from ledger.account_postings ap join v on v.id=ap.account_id where ap.transaction_id=t.id)),
    -- SV6: the private side of a transfer is replaced by a label.
    x as (select *,case when kind<>'transfer' then kind when out_name is not null and in_name is not null then 'internal'
        when in_name is not null then 'top_up' else 'move_out' end as type from e)
    select jsonb_build_object('is_self',m.is_self,
      'accounts',(select coalesce(jsonb_agg(jsonb_build_object('name',name,'kind',kind,'opening_date',opening_date,'opening_balance',opening_balance,
          'closing_balance',case when as_of is not null then ledger.balance(m.personal,id,as_of) end) order by name,id),'[]') from v),
      'totals',(select jsonb_build_object(
          'closing_balance',case when as_of is not null then (select coalesce(sum(ledger.balance(m.personal,id,as_of)),0) from v) end,
          'income',coalesce(sum(amount) filter(where type='income'),0),'top_up',coalesce(sum(amount) filter(where type='top_up'),0),
          'move_out',coalesce(sum(amount) filter(where type='move_out'),0),'corrections',coalesce(sum(amount) filter(where type='correction'),0),
          'gross_expenses',coalesce(sum(amount) filter(where type='expense'),0),'refunds',coalesce(sum(amount) filter(where type='refund'),0),
          'net_spending',coalesce(sum(amount) filter(where type='expense'),0)-coalesce(sum(amount) filter(where type='refund'),0))
        from x where not voided),
      'categories',(select coalesce(jsonb_agg(jsonb_build_object('name',name,'amount',amount) order by amount desc,name),'[]') from (
          select min(btrim(category) collate "C") name,sum(case when type='expense' then amount else -amount end) amount
          from x where not voided and type in ('expense','refund') group by lower(btrim(category))
          having sum(case when type='expense' then amount else -amount end)<>0) g),
      'transactions',(select coalesce(jsonb_agg(jsonb_build_object('economic_date',economic_date,'type',type,'amount',amount,
          'category',category,'description',description,'voided',voided,
          'account',case when type='internal' then out_name else coalesce(in_name,out_name) end,
          'to_account',case when type='internal' then in_name end) order by economic_date desc,created_at desc,id desc),'[]') from x))
    into member;
    members := members || jsonb_build_array(member);
  end loop;
  return ledger.exact_json(jsonb_build_object('month',month_start,'as_of',as_of,'members',members,
    'combined',(select jsonb_build_object(
        'closing_balance',case when as_of is not null then sum((x->'totals'->>'closing_balance')::numeric) end,
        'income',sum((x->'totals'->>'income')::numeric),'top_up',sum((x->'totals'->>'top_up')::numeric),
        'move_out',sum((x->'totals'->>'move_out')::numeric),'corrections',sum((x->'totals'->>'corrections')::numeric),
        'gross_expenses',sum((x->'totals'->>'gross_expenses')::numeric),'refunds',sum((x->'totals'->>'refunds')::numeric),
        'net_spending',sum((x->'totals'->>'net_spending')::numeric),
        'categories',(select coalesce(jsonb_agg(jsonb_build_object('name',name,'amount',amount) order by amount desc,name),'[]') from (
          select min(c->>'name' collate "C") name,sum((c->>'amount')::numeric) amount
          from jsonb_array_elements(members) y,jsonb_array_elements(y->'categories') c
          group by lower(c->>'name') having sum((c->>'amount')::numeric)<>0) g))
      from jsonb_array_elements(members) x)));
end $$;

revoke all on function ledger.check_account_visibility() from public,anon,authenticated;
revoke all on function public.save_split_income(uuid,uuid,jsonb),public.read_shared_view(uuid,date) from public,anon;
grant execute on function public.save_split_income(uuid,uuid,jsonb),public.read_shared_view(uuid,date) to authenticated;

commit;
