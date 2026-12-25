-- Bỏ giới hạn dưới 5 công khi chọn "Không tính KPI" ở màn nhập công.
-- Chạy sau worker-timesheet-controls.sql, chạy lại nhiều lần được.
-- Chỉ thay hàm manage_timesheet_period, không đổi dữ liệu, quyền hay bảng.
begin;
create or replace function trangway.manage_timesheet_period(p_id bigint, p_action text, p_from date, p_to date, p_type text default null)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, trangway as $$
declare p trangway.worker_employment_periods%rowtype;
begin
  -- Cùng khóa bảng với thao tác nhập công để hai thao tác không chạy chồng nhau.
  lock table trangway.worker_period_timesheets in share row exclusive mode;
  select * into p from trangway.worker_employment_periods where id = p_id for update;
  if not found then raise exception 'Không tìm thấy đợt làm việc'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 32 then raise exception 'Kỳ công không hợp lệ'; end if;
  if p_action = 'exclude_kpi' then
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
commit;
