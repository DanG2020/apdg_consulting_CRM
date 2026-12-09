-- Use a separate RPC so a newer deployment cannot fall back to the old
-- import behavior while the hosted database still has the earlier schema.
create function public.studio_import_prospects(p_rows jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or octet_length(p_rows::text)>384000 then
    raise invalid_parameter_value;
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_rows) as rows(item)
    where item->>'skip' is distinct from 'true'
      and (nullif(btrim(item->'data'->>'file_name'),'') is null or item ? 'merge')
  ) then
    raise invalid_parameter_value;
  end if;
  return public.studio_import_batch(p_rows);
end $$;

revoke all on function public.studio_import_prospects(jsonb) from public,anon;
grant execute on function public.studio_import_prospects(jsonb) to authenticated;
