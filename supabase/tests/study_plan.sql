begin;

insert into auth.users (id, aud, role, email) values
  ('fa000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'study-plan-a@example.invalid'),
  ('fb000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'study-plan-b@example.invalid');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'fa000000-0000-4000-8000-000000000001', true);
do $$
declare
  task_id uuid := 'fc000000-0000-4000-8000-000000000003';
  review_id uuid := 'fd000000-0000-4000-8000-000000000004';
  amounts jsonb;
begin
  if not public.study_plan_load_template() or public.study_plan_load_template() then
    raise exception 'Template must load exactly once';
  end if;
  select jsonb_object_agg(front, minutes) into amounts from
    (select front, sum(estimated_minutes) minutes from public.study_plan_tasks group by front) totals;
  if amounts is distinct from '{"enem":300,"sat":240,"computing":90,"det":60,"obmep":30}'::jsonb
     or exists (select 1 from public.study_plan_tasks where completed_on is not null) then
    raise exception 'Invalid initial template: %', amounts;
  end if;
  if not exists (select 1 from public.study_plan_settings where enem = 300 and sat = 240 and computing = 90 and det = 60 and obmep = 30)
    then raise exception 'Wrong default goals'; end if;

  insert into public.study_plan_settings (user_id, sat) values (auth.uid(), 200)
    on conflict (user_id) do update set user_id = excluded.user_id, sat = excluded.sat;
  if not found then raise exception 'Owner could not edit goals'; end if;
  insert into public.study_plan_tasks (id, title, front, estimated_minutes, priority)
    values (task_id, 'Editar e concluir', 'sat', 30, 2);
  update public.study_plan_tasks set title = 'Revisar pontuação', estimated_minutes = 35 where id = task_id;
  if not found then raise exception 'Owner could not edit pending task'; end if;
  begin
    update public.study_plan_tasks set material_url = 'javascript:example' where id = task_id;
    raise exception 'Invalid link passed the database constraint';
  exception when check_violation then null;
  end;
  if not public.study_plan_complete(task_id, 0, 38) or public.study_plan_complete(task_id, 0, 38)
    then raise exception 'Completion retry mutated the task'; end if;
  if not exists (select 1 from public.study_plan_tasks where id = task_id and actual_minutes = 38
    and completed_on = (clock_timestamp() at time zone 'America/Sao_Paulo')::date and revision = 1)
    then raise exception 'Completion was not saved'; end if;
  update public.study_plan_tasks set front = 'det' where id = task_id;
  if found then raise exception 'Completed task could change its historical front'; end if;
  if not public.study_plan_complete(task_id, 1, null) or public.study_plan_complete(task_id, 0, 38)
     or not public.study_plan_complete(task_id, 2, 33) then raise exception 'Undo or reconclusion failed'; end if;
  if not exists (select 1 from public.study_plan_tasks where id = task_id and actual_minutes = 33 and revision = 3)
    then raise exception 'Only one final completion should be stored'; end if;

  insert into public.study_plan_reviews (id, exam, subject, reason, due_date)
    values (review_id, 'Unicamp', 'Física', 'Erro de unidade', '2027-01-05');
  update public.study_plan_reviews set due_date = '2027-01-08' where id = review_id;
  update public.study_plan_reviews set reviewed_at = now() where id = review_id;
  if not exists (select 1 from public.study_plan_reviews where id = review_id and reviewed_at is not null and due_date = '2027-01-08')
    then raise exception 'Review did not persist'; end if;

  perform public.sat_submit_practice(
    'fe000000-0000-4000-8000-000000000005','bb5d789f-5ae6-4670-a301-600e20d54e01',1,'b');
  perform public.sat_review_error(
    'fe000000-0000-4000-8000-000000000005','fe000000-0000-4000-8000-000000000006');
  if not public.study_plan_reschedule_sat_error('fe000000-0000-4000-8000-000000000005', '2027-01-09')
    then raise exception 'SAT review was not rescheduled'; end if;
  if not exists (select 1 from public.sat_errors e join public.sat_error_reviews r on e.id = r.error_id
    where e.id = 'fe000000-0000-4000-8000-000000000005' and e.review_due_date = '2027-01-09'
      and e.plan_review_scheduled_at >= r.reviewed_at)
    then raise exception 'Legacy SAT error or its review was lost'; end if;
end $$;

select set_config('request.jwt.claim.sub', 'fb000000-0000-4000-8000-000000000002', true);
do $$
begin
  if exists (select 1 from public.study_plan_settings) or exists (select 1 from public.study_plan_tasks)
     or exists (select 1 from public.study_plan_reviews) then raise exception 'B can read A'; end if;
  update public.study_plan_tasks set title = 'Tentativa' where id = 'fc000000-0000-4000-8000-000000000003';
  if found then raise exception 'B can edit A'; end if;
  delete from public.study_plan_tasks;
  if found then raise exception 'B can delete A tasks'; end if;
  delete from public.study_plan_reviews;
  if found then raise exception 'B can delete A reviews'; end if;
  update public.study_plan_reviews set due_date = '2027-01-01';
  if found then raise exception 'B can edit A reviews'; end if;
  if public.study_plan_complete('fc000000-0000-4000-8000-000000000003', 3, null)
    then raise exception 'B can undo A'; end if;
  if public.study_plan_reschedule_sat_error('fe000000-0000-4000-8000-000000000005', '2027-01-11')
    then raise exception 'B can reschedule A SAT error'; end if;
  begin
    insert into public.study_plan_settings (user_id) values ('fa000000-0000-4000-8000-000000000001');
    raise exception 'B can create a record for A';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.study_plan_tasks (user_id, title, front, estimated_minutes, priority)
      values ('fa000000-0000-4000-8000-000000000001', 'Tentativa', 'sat', 30, 2);
    raise exception 'B can attribute a task to A';
  exception when insufficient_privilege then null;
  end;
  if not public.study_plan_load_template() then raise exception 'B could not initialize own plan'; end if;
  delete from public.study_plan_tasks where completed_on is null;
  if not found then raise exception 'Owner could not delete own pending tasks'; end if;
  if public.study_plan_load_template() then raise exception 'Deleted tasks reset template marker'; end if;
end $$;

select set_config('request.jwt.claim.sub', '', true);
set local role anon;
do $$
declare
  relation text;
begin
  foreach relation in array array['study_plan_settings', 'study_plan_tasks', 'study_plan_reviews'] loop
    begin
      execute format('select 1 from public.%I', relation);
      raise exception 'Anonymous can read %', relation;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    perform public.study_plan_load_template();
    raise exception 'Anonymous can load template';
  exception when insufficient_privilege then null;
  end;
end $$;

rollback;
