-- Fix: the last-owner guard must not block membership rows being cascade-
-- deleted when the organization itself is deleted (account close, cleanup).
-- If the parent org row is already gone, the delete is part of a cascade —
-- let it through.

create or replace function public.ensure_owner_remains()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  -- org being deleted → cascade; no owner invariant to protect
  if not exists (select 1 from organizations where id = old.organization_id) then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    if not exists (
      select 1 from organization_members
      where organization_id = old.organization_id
        and role = 'owner'
        and id <> old.id
    ) then
      raise exception 'organization must have at least one owner';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
