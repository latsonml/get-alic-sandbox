-- Client-callable wrapper for clearing demo data: admins only, one org at a
-- time, delegating to the private implementation.

create or replace function public.clear_demo_data(p_org uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not private.is_org_admin(p_org) then
    raise exception 'admin role required';
  end if;
  perform private.clear_demo_data(p_org);
  insert into audit_log (organization_id, actor_user_id, action)
  values (p_org, auth.uid(), 'demo_data.cleared');
end;
$$;

revoke all on function public.clear_demo_data(uuid) from public, anon;
grant execute on function public.clear_demo_data(uuid) to authenticated;
