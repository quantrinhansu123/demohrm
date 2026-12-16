do $$
declare w bigint; p bigint; second bigint; today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if (select count(*) from trangway.worker_period_timesheets where work_date = '2026-11-27') <> 1 then raise exception 'Legacy import failed'; end if;
  insert into trangway.workers(current_company_id,recruiter_id,employment_type,status) values (1,1,'seasonal','waiting_start') returning id into w;
  update trangway.workers set status = 'working' where id = w;
  select id into p from trangway.worker_employment_periods where worker_id = w and end_date is null;
  if p is null or (select start_date from trangway.worker_employment_periods where id = p) <> today then raise exception 'Start failed'; end if;
  insert into trangway.worker_period_timesheets(period_id,work_date,hours) values (p,today,8);
  second := trangway.open_worker_period(w,2,1,'official');
  if (select count(*) from trangway.worker_employment_periods where worker_id = w and end_date is null) <> 2 then raise exception 'Concurrent companies failed'; end if;
  perform trangway.close_worker_period(w,second);
  update trangway.workers set status = 'resigned' where id = w;
  begin
    update trangway.worker_period_timesheets set hours = 9 where period_id = p and work_date = today;
    raise exception 'End boundary not locked';
  exception when check_violation then null; end;
  update trangway.workers set status = 'working' where id = w;
  if (select count(*) from trangway.worker_employment_periods where worker_id = w and company_id = 1) <> 2 then raise exception 'Rehire failed'; end if;
  delete from trangway.workers where id = 1;
  if exists(select 1 from trangway.worker_period_timesheets where work_date = '2026-11-27') then raise exception 'Cascade failed'; end if;
end $$;
