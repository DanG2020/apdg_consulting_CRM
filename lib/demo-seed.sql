select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$
declare company_id uuid; won_company uuid; deal_id uuid; client_id uuid; project_id uuid; local_day date := timezone('America/Toronto',now())::date;
begin
  insert into companies(name,industry,city,website,source,owner_id) values
  ('Cedar & Finch Studio','Retail','Toronto','https://cedar-finch.example','Example research','11111111-1111-4111-8111-111111111111')
  returning id into company_id;
  select studio_create_lead(company_id,'Cedar & Finch online store','11111111-1111-4111-8111-111111111111','Confirm product catalogue and checkout requirements',local_day,325000) into deal_id;
  update deals set stage = 'proposal' where id = deal_id;
  insert into activities(company_id,deal_id,kind,body) values (company_id,deal_id,'meeting','Reviewed current catalogue workflow and agreed to map the first ten products.');
  insert into tasks(company_id,deal_id,title,due_on,owner_id) values (company_id,deal_id,'Send Cedar & Finch the scope recap',local_day,'11111111-1111-4111-8111-111111111111');
  insert into companies(name,industry,city,website) values ('Lakeshore Fixture Co.','Trade services','Mississauga','https://lakeshore-fixture.example') returning id into company_id;
  select studio_create_lead(company_id,'Lakeshore inquiry workflow','11111111-1111-4111-8111-111111111111','Book a discovery call',local_day + 2,125000) into deal_id;
  update deals set stage = 'qualified' where id = deal_id;
  insert into activities(company_id,deal_id,kind,body) values (company_id,deal_id,'call','Left a message to confirm the best person to discuss inquiry intake.');
  insert into tasks(company_id,deal_id,title,due_on,owner_id) values (company_id,deal_id,'Follow up with Lakeshore Fixture',local_day + 2,'11111111-1111-4111-8111-111111111111');
  insert into companies(name,industry,city,website) values ('Junction Supply Works','Distribution','Vaughan','https://junction-supply.example') returning id into won_company;
  select studio_create_lead(won_company,'Junction trade catalogue','11111111-1111-4111-8111-111111111111','Confirm project kickoff',local_day + 4,480000) into deal_id;
  update deals set stage = 'won' where id = deal_id;
  select studio_convert_deal(deal_id) into client_id;
  insert into projects(client_id,name,scope,stage,owner_id,due_on)
  values (client_id,'Trade catalogue refresh','Build an editable catalogue and capture inquiry details.','development','22222222-2222-4222-8222-222222222222',local_day+12) returning id into project_id;
  insert into sites(client_id,project_id,name,url,hosting) values (client_id,project_id,'Junction Supply website','https://junction-supply.example','Example hosting');
end $$;
