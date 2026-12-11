begin;

create table public.study_plan_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  enem integer not null default 300 check (enem between 0 and 10080),
  sat integer not null default 240 check (sat between 0 and 10080),
  computing integer not null default 90 check (computing between 0 and 10080),
  det integer not null default 60 check (det between 0 and 10080),
  obmep integer not null default 30 check (obmep between 0 and 10080),
  template_loaded boolean not null default false
);

create table public.study_plan_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  front text not null check (front in ('enem','sat','computing','det','obmep')),
  subject text check (
    subject is null or (front = 'enem' and subject in ('physics','chemistry','biology','essay','mixed','unicamp'))
    or (front = 'sat' and subject in ('reading-writing','math'))
    or (front = 'det' and subject in ('det','applications'))
  ),
  estimated_minutes integer not null check (estimated_minutes between 1 and 1440),
  priority integer not null check (priority between 1 and 3),
  due_date date check (due_date between date '1900-01-01' and date '9999-12-31'),
  material_url text check (char_length(material_url) <= 2048 and material_url ~* '^https?://[^[:space:]/?#]+[^[:space:]]*$'),
  completed_at timestamptz,
  completed_on date generated always as ((completed_at at time zone 'America/Sao_Paulo')::date) stored,
  actual_minutes integer check (actual_minutes between 1 and 1440),
  revision integer not null default 0,
  check ((completed_at is null) = (actual_minutes is null))
);

create index study_plan_tasks_owner_completion on public.study_plan_tasks (user_id, completed_on, id);

create table public.study_plan_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exam text not null check (exam in ('ENEM','Provão Paulista','Unicamp','SAT','DET','OBMEP','Outro')),
  subject text not null check (char_length(btrim(subject)) between 1 and 120),
  reason text not null check (char_length(btrim(reason)) between 1 and 1000),
  question_number text check (char_length(btrim(question_number)) between 1 and 80),
  question_url text check (char_length(question_url) <= 2048 and question_url ~* '^https?://[^[:space:]/?#]+[^[:space:]]*$'),
  due_date date not null check (due_date between date '1900-01-01' and date '9999-12-31'),
  reviewed_at timestamptz
);

create index study_plan_reviews_owner_due on public.study_plan_reviews (user_id, due_date, id);

alter table public.study_plan_settings enable row level security;
alter table public.study_plan_tasks enable row level security;
alter table public.study_plan_reviews enable row level security;

create policy own_plan_settings on public.study_plan_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_plan_tasks_read on public.study_plan_tasks for select to authenticated
  using (user_id = (select auth.uid()));
create policy own_plan_tasks_insert on public.study_plan_tasks for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy own_plan_tasks_update on public.study_plan_tasks for update to authenticated
  using (user_id = (select auth.uid()) and completed_at is null)
  with check (user_id = (select auth.uid()) and completed_at is null);
create policy own_plan_tasks_delete on public.study_plan_tasks for delete to authenticated
  using (user_id = (select auth.uid()) and completed_at is null);
create policy own_plan_reviews on public.study_plan_reviews for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.study_plan_settings, public.study_plan_tasks, public.study_plan_reviews from public, anon, authenticated;
grant select on public.study_plan_settings to authenticated;
grant insert (user_id, enem, sat, computing, det, obmep), update (user_id, enem, sat, computing, det, obmep)
  on public.study_plan_settings to authenticated;
grant select, delete on public.study_plan_tasks to authenticated;
grant insert (id, title, front, subject, estimated_minutes, priority, due_date, material_url),
  update (title, front, subject, estimated_minutes, priority, due_date, material_url)
  on public.study_plan_tasks to authenticated;
grant select, delete on public.study_plan_reviews to authenticated;
grant insert (id, exam, subject, reason, question_number, question_url, due_date),
  update (due_date, reviewed_at) on public.study_plan_reviews to authenticated;

create function public.study_plan_complete(p_id uuid, p_revision integer, p_minutes integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_minutes is not null and p_minutes not between 1 and 1440 then
    raise invalid_parameter_value;
  end if;
  update public.study_plan_tasks
    set completed_at = case when p_minutes is not null then clock_timestamp() end,
        actual_minutes = p_minutes, revision = revision + 1
    where id = p_id and user_id = owner_id and revision = p_revision
      and ((completed_at is null) = (p_minutes is not null));
  return found;
end;
$$;

create function public.study_plan_load_template()
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null then raise insufficient_privilege; end if;
  insert into public.study_plan_settings (user_id) values (owner_id) on conflict do nothing;
  update public.study_plan_settings
    set template_loaded = true
    where user_id = owner_id and not template_loaded
      and not exists (select 1 from public.study_plan_tasks where user_id = owner_id);
  if not found then return false; end if;

  insert into public.study_plan_tasks (user_id, title, front, subject, estimated_minutes, priority)
  select owner_id, title, front, subject, minutes, priority from (values
    ('Resolver e corrigir questões de estequiometria','enem','chemistry',60,3),
    ('Resolver exercícios de circuitos elétricos do Provão Paulista','enem','physics',60,2),
    ('Revisar genética mendeliana e resolver questões','enem','biology',30,2),
    ('Escrever uma redação do ENEM','enem','essay',60,3),
    ('Corrigir um bloco misto de questões do Provão Paulista','enem','mixed',30,2),
    ('Resolver e corrigir questões discursivas da Unicamp','enem','unicamp',60,2),
    ('Refazer erros de pontuação do SAT','sat','reading-writing',30,3),
    ('Resolver questões de transições e evidência do SAT','sat','reading-writing',60,2),
    ('Resolver e corrigir sistemas lineares do SAT','sat','math',60,2),
    ('Fazer dois blocos curtos de Math e revisar os erros','sat','math',90,2),
    ('Implementar e testar uma funcionalidade do projeto de computação','computing',null,90,2),
    ('Gravar e revisar respostas orais do DET','det','det',30,2),
    ('Organizar prazos e documentos de candidaturas internacionais','det','applications',30,2),
    ('Resolver dois problemas de combinatória da OBMEP','obmep',null,30,2)
  ) as sample(title, front, subject, minutes, priority);
  return true;
end;
$$;

alter table public.sat_errors add column plan_review_scheduled_at timestamptz;

create function public.study_plan_reschedule_sat_error(p_id uuid, p_date date)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_date is null or p_date not between date '1900-01-01' and date '9999-12-31' then
    raise invalid_parameter_value;
  end if;
  update public.sat_errors
    set review_due_date = p_date, plan_review_scheduled_at = clock_timestamp()
    where id = p_id and user_id = owner_id;
  return found;
end;
$$;

revoke all on function public.study_plan_complete(uuid, integer, integer),
  public.study_plan_load_template(), public.study_plan_reschedule_sat_error(uuid, date) from public, anon, authenticated;
grant execute on function public.study_plan_complete(uuid, integer, integer),
  public.study_plan_load_template(), public.study_plan_reschedule_sat_error(uuid, date) to authenticated;

commit;
