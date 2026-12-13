begin;

-- REMEDIATION slice 3 (D1, D2, D4, D7, N1 SQL side). Additive: old RPCs keep their signatures for deployed clients.

-- D1/D2: newest-first keyset order.
create index transaction_newest on ledger.transactions(workspace_id,economic_date desc,created_at desc,id desc);

-- Same row shape as read_transactions, newest first. Keyset cursor {economic_date,created_at,id}; all three or none.
-- Filters (all optional): account_id (either posting side), category_id (effective, so refunds follow their expense),
-- kind, q (case-insensitive literal substring of the description, at most 100 characters).
-- With account_id each row also carries running_balance: the account balance after that row in this order (D7).
create function public.read_transaction_page(w uuid, from_date date, until_date date, cursor jsonb default null,
  page_size integer default 50, filters jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c_date date; c_created timestamptz; c_id uuid; f_account uuid; f_category uuid; f_kind text; f_q text; pattern text;
begin
  if not ledger.is_member(w) then raise exception 'Access denied' using errcode='42501'; end if;
  -- SV11: a shared workspace is only ever read through read_shared_view.
  if exists(select 1 from ledger.workspaces where id=w and kind='shared') then raise exception 'Access denied' using errcode='42501'; end if;
  begin
    if from_date is null or until_date is null or from_date>=until_date or page_size is null or page_size not between 1 and 200
      or jsonb_typeof(filters)<>'object' or (cursor is not null and jsonb_typeof(cursor)<>'object')
      or exists(select 1 from jsonb_object_keys(filters) k where k not in ('account_id','category_id','kind','q')) then raise exception 'page'; end if;
    if cursor is not null then
      c_date := (cursor->>'economic_date')::date; c_created := (cursor->>'created_at')::timestamptz; c_id := (cursor->>'id')::uuid;
      if c_date is null or c_created is null or c_id is null then raise exception 'partial cursor'; end if;
    end if;
    if exists(select 1 from jsonb_each(filters) e where jsonb_typeof(e.value)<>'string') then raise exception 'filter type'; end if;
    f_account := (filters->>'account_id')::uuid; f_category := (filters->>'category_id')::uuid; f_kind := filters->>'kind'; f_q := filters->>'q';
    if f_kind not in ('income','expense','transfer','refund','correction') or length(f_q)>100 then raise exception 'filter value'; end if;
  exception when others then raise exception 'Invalid page' using errcode='22023';
  end;
  if f_q<>'' then pattern := '%'||replace(replace(replace(f_q,'\','\\'),'%','\%'),'_','\_')||'%'; end if;
  return ledger.exact_json((select coalesce(jsonb_agg(case when f_account is null then to_jsonb(x)-'running_balance' else to_jsonb(x) end
      order by x.economic_date desc,x.created_at desc,x.id desc),'[]') from
    (select t.*,coalesce(t.category_id,e.category_id) effective_category_id,
      (select jsonb_agg(to_jsonb(p)) from ledger.account_postings p where p.workspace_id=w and p.transaction_id=t.id) postings,
      case when f_account is not null then
        coalesce((select a.opening_balance from ledger.accounts a where a.workspace_id=w and a.id=f_account and a.opening_date<=t.economic_date),0)
        + coalesce((select sum(p2.amount) from ledger.account_postings p2 join ledger.transactions t2 on t2.id=p2.transaction_id
          where p2.workspace_id=w and p2.account_id=f_account and t2.voided_at is null
            and (t2.economic_date,t2.created_at,t2.id)<=(t.economic_date,t.created_at,t.id)),0) end running_balance
      from ledger.transactions t left join ledger.transactions e on e.workspace_id=w and e.id=t.original_expense_id
      where t.workspace_id=w and t.economic_date>=from_date and t.economic_date<until_date
        and (c_id is null or (t.economic_date,t.created_at,t.id)<(c_date,c_created,c_id))
        and (f_account is null or exists(select 1 from ledger.account_postings p where p.workspace_id=w and p.transaction_id=t.id and p.account_id=f_account))
        and (f_category is null or coalesce(t.category_id,e.category_id)=f_category)
        and (f_kind is null or t.kind=f_kind)
        and (pattern is null or t.description ilike pattern)
      order by t.economic_date desc,t.created_at desc,t.id desc limit page_size) x));
end $$;

-- D1: Overview always gets the month's latest entries.
create function public.read_workspace_overview_v2(w uuid, month_start date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not ledger.is_member(w) then raise exception 'Access denied' using errcode='42501'; end if;
  if month_start is null or extract(day from month_start)<>1 then raise exception 'Month start required' using errcode='22023'; end if;
  return jsonb_build_object(
    'workspace',public.read_workspace(w),
    'report',public.monthly_report(w,month_start),
    'transactions',public.read_transaction_page(w,month_start,(month_start+interval '1 month')::date,null,50,'{}'));
end $$;

revoke all on function public.read_transaction_page(uuid,date,date,jsonb,integer,jsonb),public.read_workspace_overview_v2(uuid,date) from public,anon;
grant execute on function public.read_transaction_page(uuid,date,date,jsonb,integer,jsonb),public.read_workspace_overview_v2(uuid,date) to authenticated;

-- N1 SQL side: an omitted archived flag keeps the stored value; archived_at is set only on false→true and kept on later saves.
-- Otherwise unchanged from 005 (grants carry over with create or replace).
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
      values(item,w,p->>'name',ledger.money(p->'target_amount'),(p->>'deadline')::date,case when (p->>'archived')::boolean then now() end)
      on conflict(id) do update set name=excluded.name,target_amount=excluded.target_amount,deadline=excluded.deadline,
        archived_at=excluded.archived_at,version=ledger.savings_goals.version+1
      where ledger.savings_goals.workspace_id=w returning to_jsonb(ledger.savings_goals.*) into r;
  end if;
  if r is null then raise exception 'Record unavailable' using errcode='42501'; end if;
  return ledger.finish_operation(w,op,entity,item,b,r);
end $$;

commit;
