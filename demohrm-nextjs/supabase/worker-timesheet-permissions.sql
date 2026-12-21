-- Repair Data API permissions for manual timesheet entry.
-- Safe to re-run after worker-employment-periods.sql.
begin;

grant usage on schema trangway to anon, authenticated, service_role;

grant select on trangway.worker_employment_periods
  to anon, authenticated, service_role;
grant select, insert, update, delete on trangway.worker_period_timesheets
  to anon, authenticated, service_role;
-- The board endpoint also reads these existing HR tables to resolve names.
grant select on trangway.companies, trangway.workers, trangway.staff
  to anon, authenticated, service_role;

alter table trangway.worker_employment_periods enable row level security;
alter table trangway.worker_period_timesheets enable row level security;

drop policy if exists employment_period_read on trangway.worker_employment_periods;
create policy employment_period_read on trangway.worker_employment_periods
  for select to anon, authenticated using (true);

drop policy if exists period_timesheet_access on trangway.worker_period_timesheets;
create policy period_timesheet_access on trangway.worker_period_timesheets
  for all to anon, authenticated using (true) with check (true);

notify pgrst, 'reload schema';
commit;

-- Expected: schema usage, period read, and timesheet CRUD are true for anon.
select
  has_schema_privilege('anon', 'trangway', 'USAGE') as anon_schema_usage,
  has_table_privilege('anon', 'trangway.worker_employment_periods', 'SELECT') as anon_can_read_periods,
  has_table_privilege('anon', 'trangway.worker_period_timesheets', 'INSERT') as anon_can_insert_timesheets,
  has_table_privilege('anon', 'trangway.worker_period_timesheets', 'UPDATE') as anon_can_update_timesheets,
  has_table_privilege('anon', 'trangway.worker_period_timesheets', 'DELETE') as anon_can_delete_timesheets,
  has_table_privilege('anon', 'trangway.companies', 'SELECT') as anon_can_read_companies,
  has_table_privilege('anon', 'trangway.workers', 'SELECT') as anon_can_read_workers,
  has_table_privilege('anon', 'trangway.staff', 'SELECT') as anon_can_read_staff;
