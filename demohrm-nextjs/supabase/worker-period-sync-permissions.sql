-- Required by ensureOpenPeriodsFromWorkerDates in the board GET endpoint.
-- Uses the project's existing anon Data API permission model.
begin;
grant insert (worker_id, company_id, recruiter_id, employment_type, start_date, lock_start, lock_end)
  on trangway.worker_employment_periods to anon, authenticated, service_role;
grant update (start_date, end_date) on trangway.worker_employment_periods
  to anon, authenticated, service_role;

-- Resolve the identity sequence rather than assuming its name.
do $$
declare identity_sequence text;
begin
  identity_sequence := pg_get_serial_sequence('trangway.worker_employment_periods', 'id');
  if identity_sequence is not null then
    execute format('grant usage on sequence %s to anon, authenticated, service_role', identity_sequence);
  end if;
end $$;

drop policy if exists employment_period_sync_insert on trangway.worker_employment_periods;
create policy employment_period_sync_insert on trangway.worker_employment_periods
  for insert to anon, authenticated with check (true);
drop policy if exists employment_period_sync_update on trangway.worker_employment_periods;
create policy employment_period_sync_update on trangway.worker_employment_periods
  for update to anon, authenticated using (true) with check (true);
notify pgrst, 'reload schema';
commit;

select
  has_column_privilege('anon', 'trangway.worker_employment_periods', 'start_date', 'UPDATE') as can_sync_start_date,
  has_column_privilege('anon', 'trangway.worker_employment_periods', 'end_date', 'UPDATE') as can_reopen_period,
  has_column_privilege('anon', 'trangway.worker_employment_periods', 'worker_id', 'INSERT') as can_insert_period,
  has_sequence_privilege('anon', pg_get_serial_sequence('trangway.worker_employment_periods', 'id'), 'USAGE') as can_generate_period_id;
