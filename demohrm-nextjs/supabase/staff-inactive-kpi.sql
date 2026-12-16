-- Ghi nhận ngày ngừng để giữ KPI đến ngày 25 của kỳ tương ứng.
begin;
alter table trangway.staff add column if not exists inactive_since date;

-- Hồ sơ đã ngừng trước migration chưa có ngày lịch sử. Dùng ngày triển khai.
update trangway.staff set inactive_since = (now() at time zone 'Asia/Ho_Chi_Minh')::date
where status::text = 'inactive' and inactive_since is null;

create or replace function trangway.track_staff_inactive_date() returns trigger
language plpgsql set search_path = pg_catalog, trangway as $$
begin
  if new.status::text = 'inactive' then
    if tg_op = 'INSERT' then new.inactive_since := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
    elsif old.status::text is distinct from 'inactive' then new.inactive_since := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
    else new.inactive_since := old.inactive_since;
    end if;
  else new.inactive_since := null;
  end if;
  return new;
end $$;
drop trigger if exists staff_inactive_date on trangway.staff;
create trigger staff_inactive_date before insert or update of status on trangway.staff
for each row execute function trangway.track_staff_inactive_date();
notify pgrst, 'reload schema';
commit;
