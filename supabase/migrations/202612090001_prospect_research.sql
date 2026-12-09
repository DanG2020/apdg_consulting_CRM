-- Imported research is separate from a live opportunity and from user-editable company notes.
alter table public.companies
  add column prospect_research jsonb not null default '{}' check (
    jsonb_typeof(prospect_research)='object' and octet_length(prospect_research::text)<=15000),
  add column prospect_priority text not null default '' check (prospect_priority in ('','high','normal','low'));

revoke insert, update on public.companies from authenticated;
grant insert(name,industry,category,city,region,province,website,company_size,source,source_urls,
  researched_on,verified_at,verification,notes,ai_findings,tags,ecommerce,latitude,longitude,coordinate_source,owner_id,prospect_priority),
 update(name,industry,category,city,region,province,website,company_size,source,source_urls,
  researched_on,verified_at,verification,notes,ai_findings,tags,ecommerce,latitude,longitude,coordinate_source,owner_id,prospect_priority)
 on public.companies to authenticated;

create or replace function studio_private.apply_import_row(p_row jsonb, p_merge uuid) returns boolean
language plpgsql set search_path = '' as $$
declare entry public.companies%rowtype; matches uuid[]; source_link text;
  uploaded boolean := coalesce(p_row->>'file_name','') <> '';
  research jsonb := '{}'::jsonb;
begin
  if jsonb_typeof(p_row) <> 'object' or octet_length(p_row::text)>14000
     or nullif(btrim(p_row->>'name'),'') is null then
    raise exception 'Business name is required' using errcode='22023';
  end if;
  if length(p_row->>'name')>160 or length(coalesce(p_row->>'website',''))>2048
     or length(coalesce(p_row->>'source_url',''))>2048 or length(coalesce(p_row->>'notes',''))>2000
     or length(coalesce(p_row->>'ai_findings',''))>3000 then
    raise exception 'A field is too long' using errcode='22023';
  end if;
  if coalesce(p_row->>'website','') <> '' and p_row->>'website' !~* '^https?://[^/[:space:]@]+([/?#][^[:space:]]*)?$'
     or coalesce(p_row->>'source_url','') <> '' and p_row->>'source_url' !~* '^https?://[^/[:space:]@]+([/?#][^[:space:]]*)?$' then
    raise exception 'Website and source URLs must use HTTP or HTTPS' using errcode='22023';
  end if;
  if uploaded then
    if length(p_row->>'file_name')>200 or length(coalesce(p_row->>'sheet_name',''))>160
       or length(coalesce(p_row->>'research_findings',''))>3000 or length(coalesce(p_row->>'fit_notes',''))>2000
       or length(coalesce(p_row->>'public_phone',''))>80 or length(coalesce(p_row->>'street_address',''))>300
       or length(coalesce(p_row->>'original_fit',''))>160 or length(coalesce(p_row->>'reported_stage',''))>160
       or nullif(p_row->>'source_row','')::integer not between 2 and 1000000
       or nullif(p_row->>'website_pain_score','')::numeric not between 0 and 100
       or nullif(p_row->>'ability_to_pay','')::integer not between 1 and 5
       or nullif(p_row->>'google_rating','')::numeric not between 0 and 5
       or nullif(p_row->>'google_reviews','')::integer<0
       or p_merge is not null then
      raise invalid_parameter_value;
    end if;
    research := jsonb_strip_nulls(jsonb_build_object(
      'file_name',p_row->>'file_name','sheet_name',nullif(p_row->>'sheet_name',''),
      'source_row',nullif(p_row->>'source_row','')::integer,
      'source',nullif(p_row->>'source',''),'source_url',nullif(p_row->>'source_url',''),
      'reported_date',nullif(p_row->>'researched_on',''),'findings',nullif(p_row->>'research_findings',''),
      'website_pain_score',nullif(p_row->>'website_pain_score','')::numeric,'ability_to_pay',nullif(p_row->>'ability_to_pay','')::integer,
      'google_rating',nullif(p_row->>'google_rating','')::numeric,'google_reviews',nullif(p_row->>'google_reviews','')::integer,
      'public_phone',nullif(p_row->>'public_phone',''),'street_address',nullif(p_row->>'street_address',''),
      'original_fit',nullif(p_row->>'original_fit',''),'fit_notes',nullif(p_row->>'fit_notes',''),
      'reported_stage',nullif(p_row->>'reported_stage','')));
  end if;
  entry.verification := coalesce(nullif(p_row->>'verification',''),'unverified');
  if entry.verification not in ('unverified','partial','verified') or
     (entry.verification='verified' and (coalesce(p_row->>'verified_at','')='' or coalesce(p_row->>'source_url','')='')) then
    raise exception 'Verification needs a date and source' using errcode='22023';
  end if;
  if coalesce(p_row->>'researched_on','') <> '' and p_row->>'researched_on' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
     or coalesce(p_row->>'verified_at','') <> '' and p_row->>'verified_at' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'Use YYYY-MM-DD for research and verification dates' using errcode='22023';
  end if;
  source_link := nullif(p_row->>'source_url','');
  select array_agg(id) into matches from public.companies
   where (lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))=lower(regexp_replace(btrim(p_row->>'name'), '\s+', ' ', 'g'))
          and lower(btrim(city))=lower(btrim(coalesce(p_row->>'city',''))))
      or (studio_private.company_domain(coalesce(p_row->>'website',''))<>'' and
          studio_private.company_domain(website)=studio_private.company_domain(p_row->>'website'));

  if p_merge is not null then
    if coalesce(cardinality(matches),0) <> 1 or matches[1] <> p_merge then
      raise exception 'The match changed. Preview this row again.' using errcode='22023';
    end if;
    update public.companies set
      source_urls = case when source_link is null or source_link=any(source_urls) then source_urls else array_append(source_urls,source_link) end,
      researched_on = greatest(researched_on,nullif(p_row->>'researched_on','')::date),
      notes = case when notes='' then coalesce(p_row->>'notes','') else notes end,
      ai_findings = case when ai_findings='' then coalesce(p_row->>'ai_findings','') else ai_findings end
    where id=p_merge;
    return false;
  end if;
  if matches is not null then raise unique_violation; end if;
  insert into public.companies(name,industry,category,city,region,province,website,source,source_urls,researched_on,verified_at,verification,notes,ai_findings,owner_id,prospect_research)
  values (btrim(p_row->>'name'),left(coalesce(p_row->>'industry',''),160),left(coalesce(p_row->>'category',''),160),
    left(coalesce(p_row->>'city',''),160),left(coalesce(p_row->>'region',''),160),left(coalesce(nullif(p_row->>'province',''),'ON'),40),
    coalesce(p_row->>'website',''),left(coalesce(nullif(p_row->>'source',''),'CSV import'),160),
    case when source_link is null then array[]::text[] else array[source_link] end,
    nullif(p_row->>'researched_on','')::date,
    case when entry.verification='verified' then nullif(p_row->>'verified_at','')::date end,
    entry.verification,coalesce(p_row->>'notes',''),coalesce(p_row->>'ai_findings',''),auth.uid(),research)
  returning id into entry.id;
  if not uploaded then
    perform public.studio_create_lead(entry.id, btrim(p_row->>'name'),auth.uid(),'Review sources and qualify',null,0);
  end if;
  return true;
end $$;
revoke all on function studio_private.apply_import_row(jsonb,uuid) from public;

create or replace function public.studio_import_batch(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare item jsonb; row_no int:=0; added int:=0; merged int:=0; issues jsonb:='[]';
begin
  if coalesce(studio_private.member_role(),'') not in ('admin','sales') then raise insufficient_privilege; end if;
  if p_rows is null or jsonb_typeof(p_rows)<>'array' or octet_length(p_rows::text)>384000 then
    raise exception 'Invalid batch' using errcode='22023';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 250 then raise exception 'Invalid batch size' using errcode='22023'; end if;
  if not public.studio_claim_import() then
    return jsonb_build_object('limited',true,'imported',0,'merged',0,'errors',issues);
  end if;
  for item in select value from jsonb_array_elements(p_rows) loop
    row_no:=row_no+1;
    if item->>'skip' = 'true' then continue; end if;
    begin
      if studio_private.apply_import_row(item->'data',nullif(item->>'merge','')::uuid) then added:=added+1;
      else merged:=merged+1; end if;
    exception when unique_violation then
      issues:=issues || jsonb_build_array(jsonb_build_object('row',row_no,'issue','Duplicate company. Review or skip the match.'));
    when check_violation or not_null_violation or invalid_parameter_value or invalid_text_representation or datetime_field_overflow or invalid_datetime_format or numeric_value_out_of_range then
      issues:=issues || jsonb_build_array(jsonb_build_object('row',row_no,'issue','Invalid research data or match changed. Preview the row again.'));
    end;
  end loop;
  return jsonb_build_object('limited',false,'imported',added,'merged',merged,'errors',issues);
end $$;
revoke all on function public.studio_import_batch(jsonb) from public,anon;
grant execute on function public.studio_import_batch(jsonb) to authenticated;
