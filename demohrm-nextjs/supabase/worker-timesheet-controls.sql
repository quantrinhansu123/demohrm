-- Chạy sau worker-employment-periods.sql. Không cần thêm key.
-- Enum được thêm ngoài giao dịch chính để PostgreSQL cho phép dùng sau commit.
do $$
declare enum_name regtype;
begin
  select a.atttypid::regtype into enum_name from pg_attribute a join pg_type t on t.oid=a.atttypid
  where a.attrelid='trangway.workers'::regclass and a.attname='employment_type' and t.typtype='e';
  if enum_name is not null then execute format('alter type %s add value if not exists %L',enum_name,'probation'); end if;
end $$;
begin;
alter table trangway.workers add column if not exists staff_profile_id bigint references trangway.staff(id) on delete set null;
-- Chỉ đánh dấu hồ sơ nhập cũ có mã số 23–48 ở Toyotaki và trùng nhân sự.
-- Không xóa hồ sơ hay công đã lưu. Không đối chiếu tên khi chạy ứng dụng.
update trangway.workers w set staff_profile_id = s.id
from trangway.staff s, trangway.companies c
where w.current_company_id=c.id and lower(trim(c.short_name))='toyotaki - khai quang'
  and w.code in ('23','24','25','26','27','28','29','30','31','32','33','34','35','36','37','38','39','40','41','42','43','44','45','46','47','48')
  and lower(trim(w.full_name))=lower(trim(s.full_name))
  and (select count(*) from trangway.staff x where lower(trim(x.full_name))=lower(trim(w.full_name)))=1
  and w.staff_profile_id is null;
alter table trangway.worker_employment_periods add column if not exists kpi_excluded boolean not null default false;

-- Nhập công toàn kỳ, kể cả ngày trước vào làm và sau nghỉ việc.
create or replace function trangway.validate_period_timesheet() returns trigger
language plpgsql security definer set search_path = pg_catalog, trangway as $$
begin
  if tg_op = 'DELETE' then return old; end if;
  if not exists (select 1 from trangway.worker_employment_periods where id = new.period_id) then
    raise exception 'Không tìm thấy đợt làm việc' using errcode = '23503';
  end if;
  return new;
end $$;

create or replace function trangway.manage_timesheet_period(p_id bigint, p_action text, p_from date, p_to date, p_type text default null)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, trangway as $$
declare p trangway.worker_employment_periods%rowtype; total integer;
begin
  -- Cùng khóa bảng với thao tác nhập công để kiểm tra ngưỡng ổn định.
  lock table trangway.worker_period_timesheets in share row exclusive mode;
  select * into p from trangway.worker_employment_periods where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đợt làm việc'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 32 then raise exception 'Kỳ công không hợp lệ'; end if;
  if p_action = 'exclude_kpi' then
    select count(*) into total from trangway.worker_period_timesheets
      where period_id = p_id and work_date between p_from and p_to and not absent and hours > 0;
    if total >= 5 then raise exception 'Từ 5 công trở lên không được chọn Không tính KPI'; end if;
    update trangway.worker_employment_periods set kpi_excluded = true where id = p_id;
  elsif p_action = 'include_kpi' then
    update trangway.worker_employment_periods set kpi_excluded = false where id = p_id;
  elsif p_action = 'resign' then
    update trangway.worker_employment_periods set end_date = greatest(start_date, (now() at time zone 'Asia/Ho_Chi_Minh')::date), lock_end = false where id = p_id;
    if not exists (select 1 from trangway.worker_employment_periods where worker_id=p.worker_id and end_date is null) then
      update trangway.workers set status='resigned' where id=p.worker_id;
    end if;
  elsif p_action = 'type' and p_type in ('official','seasonal','probation') then
    update trangway.worker_employment_periods set employment_type = p_type where id = p_id;
  else raise exception 'Thao tác không hợp lệ'; end if;
  select * into p from trangway.worker_employment_periods where id = p_id;
  return jsonb_build_object('endDate', p.end_date, 'kpiExcluded', p.kpi_excluded);
end $$;
-- Dùng quyền của API hiện có. API ứng dụng kiểm tra vai trò ban giám đốc.
-- RLS của bảng phải cho phép các cập nhật tương ứng trong mô hình anon hiện tại.
grant update (end_date, lock_end, employment_type, kpi_excluded) on trangway.worker_employment_periods to anon, authenticated, service_role;
drop policy if exists employment_period_manage on trangway.worker_employment_periods;
create policy employment_period_manage on trangway.worker_employment_periods for update to anon, authenticated using (true) with check (true);
revoke all on function trangway.manage_timesheet_period(bigint,text,date,date,text) from public;
grant execute on function trangway.manage_timesheet_period(bigint,text,date,date,text) to anon, authenticated, service_role;
create or replace function trangway.open_worker_period(p_worker bigint, p_company bigint, p_recruiter bigint, p_type text)
returns bigint language plpgsql security definer set search_path = pg_catalog, trangway as $$
declare result bigint; today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if p_company is null or p_type is null or p_type not in ('official','seasonal','probation') then
    raise exception 'Công ty hoặc loại lao động không hợp lệ' using errcode = '23514';
  end if;
  perform 1 from trangway.workers where id = p_worker for update;
  if not found then raise exception 'Không tìm thấy NLĐ' using errcode = '23503'; end if;
  insert into trangway.worker_employment_periods(worker_id, company_id, recruiter_id, employment_type, start_date)
    values (p_worker, p_company, p_recruiter, p_type, today) returning id into result;
  return result;
end $$;

create table if not exists trangway.staff_kpi_exclusions (
  staff_id bigint not null references trangway.staff(id) on delete cascade,
  kpi_month text not null check (kpi_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  primary key(staff_id,kpi_month)
);
alter table trangway.staff_kpi_exclusions enable row level security;
grant select, insert, delete on trangway.staff_kpi_exclusions to anon, authenticated, service_role;
drop policy if exists staff_kpi_exclusions_access on trangway.staff_kpi_exclusions;
create policy staff_kpi_exclusions_access on trangway.staff_kpi_exclusions for all to anon, authenticated using (true) with check (true);
notify pgrst, 'reload schema';
commit;
