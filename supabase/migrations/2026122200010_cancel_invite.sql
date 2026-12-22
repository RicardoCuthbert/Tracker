begin;

-- Audit 2026-12-22 #11. Additive. The owner cancels, or the invited person declines, an invitation nobody accepted yet.
-- It frees the reserved seat. Leaving or removing an accepted member stays closed until O03 is decided.
create function public.cancel_invite(invitation uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i ledger.workspace_invites;
begin
  if not ledger.allowed() then raise exception 'Access denied' using errcode='42501'; end if;
  select * into i from ledger.workspace_invites where id=invitation;
  -- Same answer for a missing invitation and someone else's.
  if i.id is null or (i.recipient_id<>auth.uid() and not (ledger.is_member(i.workspace_id)
    and exists(select 1 from ledger.workspaces where id=i.workspace_id and owner_user_id=auth.uid()))) then
    raise exception 'Invitation unavailable' using errcode='42501'; end if;
  -- Workspace first, like accept_invite, so cancel and accept cannot both win.
  perform 1 from ledger.workspaces where id=i.workspace_id for update;
  select * into i from ledger.workspace_invites where id=invitation for update;
  if i.accepted_at is not null then raise exception 'Invitation unavailable' using errcode='42501'; end if;
  -- A repeated cancel changes nothing.
  update ledger.workspace_invites set revoked_at=now() where id=invitation and revoked_at is null;
  return invitation;
end $$;

revoke all on function public.cancel_invite(uuid) from public,anon;
grant execute on function public.cancel_invite(uuid) to authenticated;

commit;
