-- KPI theo nhân sự và tháng. Cấp quyền theo cách các bảng hiện có của dự án.
begin;
create table if not exists trangway.staff_monthly_kpi (
  staff_id bigint not null references trangway.staff(id),
  kpi_month text not null check (kpi_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  kpi_value numeric(12,2) not null check (kpi_value >= 0),
  updated_by bigint references trangway.staff(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (staff_id, kpi_month)
);
create index if not exists staff_monthly_kpi_month_idx on trangway.staff_monthly_kpi(kpi_month);
alter table trangway.staff_monthly_kpi disable row level security;
grant usage on schema trangway to anon, authenticated, service_role;
grant select, insert, update, delete on trangway.staff_monthly_kpi to anon, authenticated, service_role;
notify pgrst, 'reload schema';
commit;
