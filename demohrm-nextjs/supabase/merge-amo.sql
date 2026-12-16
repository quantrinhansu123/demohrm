-- Preview: select id, short_name, status from trangway.companies
-- where lower(trim(short_name)) in ('amo','amo - khai quang');
begin;
create table if not exists trangway.amo_merge_audit (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  table_name text not null, column_name text not null,
  old_company_id bigint not null, new_company_id bigint not null,
  before_rows jsonb not null
);
alter table trangway.amo_merge_audit enable row level security;
revoke all on trangway.amo_merge_audit from anon, authenticated;
do $$
declare target_id bigint; source_id bigint; n integer; r record; snapshot jsonb;
begin
  lock table trangway.companies, trangway.workers, trangway.worker_employment_periods in share row exclusive mode;
  select count(*), min(id) into n, target_id from trangway.companies where lower(trim(short_name))='amo';
  if n<>1 then raise exception 'Cần đúng một công ty AMO'; end if;
  select count(*), min(id) into n, source_id from trangway.companies where lower(trim(short_name))='amo - khai quang';
  if n<>1 then raise exception 'Cần đúng một công ty AMO - khai quang'; end if;
  if exists (select 1 from trangway.worker_employment_periods a join trangway.worker_employment_periods b on a.worker_id=b.worker_id
    where a.company_id=source_id and b.company_id=target_id and a.end_date is null and b.end_date is null) then
    raise exception 'Có NLĐ có đợt đang mở tại cả hai công ty. Cần xử lý trước khi gộp';
  end if;
  alter table trangway.workers disable trigger worker_transition_dates;
  alter table trangway.workers disable trigger worker_employment_tracking;
  for r in
    select n.nspname as schema_name,c.relname as table_name,a.attname as column_name
    from pg_constraint fk join pg_class c on c.oid=fk.conrelid join pg_namespace n on n.oid=c.relnamespace
    join pg_attribute a on a.attrelid=fk.conrelid and a.attnum=fk.conkey[1]
    where fk.contype='f' and fk.confrelid='trangway.companies'::regclass and cardinality(fk.conkey)=1
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from %I.%I t where %I=$1',r.schema_name,r.table_name,r.column_name) into snapshot using source_id;
    insert into trangway.amo_merge_audit(table_name,column_name,old_company_id,new_company_id,before_rows)
      values (r.schema_name||'.'||r.table_name,r.column_name,source_id,target_id,snapshot);
    execute format('update %I.%I set %I=$1 where %I=$2',r.schema_name,r.table_name,r.column_name,r.column_name) using target_id,source_id;
  end loop;
  for r in select c.table_name from information_schema.columns c join information_schema.tables t using (table_schema,table_name) where c.table_schema='trangway' and c.column_name='company_name' and t.table_type='BASE TABLE' loop
    execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from trangway.%I t where lower(trim(company_name))=''amo - khai quang''',r.table_name) into snapshot;
    insert into trangway.amo_merge_audit(table_name,column_name,old_company_id,new_company_id,before_rows)
      values ('trangway.'||r.table_name,'company_name',source_id,target_id,snapshot);
    execute format('update trangway.%I set company_name=''AMO'' where lower(trim(company_name))=''amo - khai quang''',r.table_name);
  end loop;
  insert into trangway.amo_merge_audit(table_name,column_name,old_company_id,new_company_id,before_rows)
    select 'trangway.companies','status',source_id,target_id,jsonb_agg(to_jsonb(c)) from trangway.companies c where id in (source_id,target_id);
  update trangway.companies set status='inactive' where id=source_id;
  alter table trangway.workers enable trigger worker_transition_dates;
  alter table trangway.workers enable trigger worker_employment_tracking;
end $$;
-- Khôi phục theo created_at của một lần gộp trong amo_merge_audit.
create or replace function trangway.rollback_amo_merge(p_created_at timestamptz)
returns void language plpgsql set search_path=pg_catalog,trangway as $restore$
declare r record; saved jsonb; predicate text; key_name text;
begin
  lock table trangway.companies, trangway.workers, trangway.worker_employment_periods in share row exclusive mode;
  alter table trangway.workers disable trigger worker_transition_dates;
  alter table trangway.workers disable trigger worker_employment_tracking;
  for r in select * from trangway.amo_merge_audit where created_at=p_created_at order by id desc loop
    for saved in select value from jsonb_array_elements(r.before_rows) loop
      predicate := '';
      for key_name in select a.attname from pg_index i join pg_attribute a on a.attrelid=i.indrelid and a.attnum=any(i.indkey)
        where i.indrelid=r.table_name::regclass and i.indisprimary loop
        if predicate<>'' then predicate:=predicate||' and '; end if;
        if key_name=r.column_name then
          predicate:=predicate||format('to_jsonb(t)->%L = $2',key_name);
        else
          predicate:=predicate||format('to_jsonb(t)->%L = $1->%L',key_name,key_name);
        end if;
      end loop;
      if predicate='' then raise exception 'Bảng % thiếu khóa chính để khôi phục',r.table_name; end if;
      execute format('update %s t set %I = (jsonb_populate_record(null::%s,$1)).%I where %s',r.table_name::regclass,r.column_name,r.table_name::regclass,r.column_name,predicate) using saved, case when r.column_name='company_name' then to_jsonb('AMO'::text) else to_jsonb(r.new_company_id) end;
    end loop;
  end loop;
  alter table trangway.workers enable trigger worker_transition_dates;
  alter table trangway.workers enable trigger worker_employment_tracking;
end $restore$;
revoke all on function trangway.rollback_amo_merge(timestamptz) from public,anon,authenticated;
notify pgrst, 'reload schema';
commit;
