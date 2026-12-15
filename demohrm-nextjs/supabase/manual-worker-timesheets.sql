-- Công nhập thủ công theo ngày. Chạy một lần trong Supabase SQL Editor.
begin;
create table if not exists trangway.manual_worker_timesheets (
  worker_id bigint not null references trangway.workers(id),
  work_date date not null,
  hours numeric(5,2),
  shift_type text not null default 'day' check (shift_type in ('day', 'night')),
  absent boolean not null default false,
  updated_by bigint references trangway.staff(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (worker_id, work_date),
  check ((absent and hours is null) or (not absent and hours is not null and hours > 0 and hours <= 24))
);
create index if not exists manual_worker_timesheets_date_idx
  on trangway.manual_worker_timesheets(work_date);

-- Cùng cách cấp quyền với advances và commission_entries.
-- Quyền anon cho phép truy cập trực tiếp Data API của bảng này.
alter table trangway.manual_worker_timesheets disable row level security;
grant usage on schema trangway to anon, authenticated, service_role;
grant select, insert, update, delete on trangway.manual_worker_timesheets
  to anon, authenticated, service_role;
notify pgrst, 'reload schema';
commit;

-- Kết quả mong đợi: rls_enabled = false, anon_can_insert/update = true.
select c.relrowsecurity as rls_enabled,
       has_table_privilege('anon', 'trangway.manual_worker_timesheets', 'INSERT') as anon_can_insert,
       has_table_privilege('anon', 'trangway.manual_worker_timesheets', 'UPDATE') as anon_can_update
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'trangway' and c.relname = 'manual_worker_timesheets';
