-- Read-only restore/rollback verification. Run on the source project and on the restored one; every row must match.
-- Prints row counts, ID fingerprints (md5 of sorted IDs) and whole-table money totals only:
-- no emails, names, notes or per-workspace figures. Run it in the SQL Editor or psql; never paste results into tickets.
-- Two statements: if the SQL Editor shows only one result, select and run each statement on its own.
select 'auth.users' as table_name, count(*) as row_count, md5(coalesce(string_agg(id::text, ',' order by id), '')) as id_fingerprint, null::numeric as money_total from auth.users
union all select 'ledger.allowed_users', count(*), md5(coalesce(string_agg(user_id::text, ',' order by user_id), '')), null from ledger.allowed_users
union all select 'ledger.profiles', count(*), md5(coalesce(string_agg(user_id::text, ',' order by user_id), '')), null from ledger.profiles
union all select 'ledger.workspaces', count(*), md5(coalesce(string_agg(id::text, ',' order by id), '')), null from ledger.workspaces
union all select 'ledger.workspace_members', count(*), md5(coalesce(string_agg(workspace_id::text || ':' || user_id::text, ',' order by workspace_id, user_id), '')), null from ledger.workspace_members
union all select 'ledger.workspace_invites', count(*), md5(coalesce(string_agg(id::text, ',' order by id), '')), null from ledger.workspace_invites
union all select 'ledger.accounts', count(*), md5(coalesce(string_agg(id::text, ',' order by id), '')), sum(opening_balance) from ledger.accounts
union all select 'ledger.categories', count(*), md5(coalesce(string_agg(id::text, ',' order by id), '')), null from ledger.categories
union all select 'ledger.transactions', count(*), md5(coalesce(string_agg(id::text, ',' order by id), '')), sum(amount) from ledger.transactions
union all select 'ledger.account_postings', count(*), md5(coalesce(string_agg(transaction_id::text || ':' || account_id::text, ',' order by transaction_id, account_id), '')), sum(amount) from ledger.account_postings
union all select 'ledger.monthly_budgets', count(*), md5(coalesce(string_agg(id::text, ',' order by id), '')), sum(amount) from ledger.monthly_budgets
union all select 'ledger.savings_goals', count(*), md5(coalesce(string_agg(id::text, ',' order by id), '')), sum(target_amount) from ledger.savings_goals
union all select 'ledger.goal_contributions', count(*), md5(coalesce(string_agg(id::text, ',' order by id), '')), sum(amount) from ledger.goal_contributions
union all select 'ledger.mutation_operations', count(*), md5(coalesce(string_agg(workspace_id::text || ':' || actor_id::text || ':' || operation_id::text, ',' order by workspace_id, actor_id, operation_id), '')), null from ledger.mutation_operations
union all select 'ledger.audit_events', count(*), md5(coalesce(string_agg(id::text, ',' order by id), '')), null from ledger.audit_events
order by table_name;

-- After a restore the audit ID sequence must be ahead of every restored event, or the next write fails (23505).
select coalesce((select max(id) from ledger.audit_events), 0) as max_audit_id,
  (select last_value from ledger.audit_events_id_seq) as audit_sequence_last_value,
  coalesce((select max(id) from ledger.audit_events), 0) <= (select last_value from ledger.audit_events_id_seq) as audit_sequence_ok;
