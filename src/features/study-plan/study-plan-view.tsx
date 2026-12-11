"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Clock3, ExternalLink, Plus, X } from "lucide-react";
import { cloneElement, useEffect, useId, useRef, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { PageIntro } from "@/components/page-intro";
import { Button } from "@/components/ui/button";
import { formatCivilDate, toStudyDate } from "@/lib/format-date";
import styles from "@/features/workspace/workspace.module.css";
import { savePlanChange } from "./actions";
import {
  completedMinutes, datePlus, EXAMS, FRONT_KEYS, FRONTS, materialUrl, PLAN_PATH, PRIORITIES,
  recommendTask, SUBJECTS, type Front, type Review, type Task,
} from "./model";
import plan from "./study-plan.module.css";

interface Props {
  pending: Task[];
  currentDone: Task[];
  displayedDone: Task[];
  reviews: Review[];
  goals: Record<Front, number>;
  templateAvailable: boolean;
  today: string;
  currentStart: string;
  displayedStart: string;
}

type DialogState =
  | { mode: "task"; task: Task }
  | { mode: "edit"; task: Task }
  | { mode: "new"; id: string; minutes: number }
  | { mode: "goals" }
  | { mode: "review-new"; id: string }
  | { mode: "reschedule"; review: Review };

const TIMES = [30, 60, 90];
const DialogTitles = {
  task: "Detalhes da tarefa", edit: "Editar tarefa", new: "Criar tarefa",
  goals: "Editar metas semanais", "review-new": "Registrar erro", reschedule: "Remarcar revisão",
};

function Field({ label, full = false, children }: { label: string; full?: boolean; children: ReactElement<{ id?: string }> }) {
  const id = useId();
  return <div className={full ? styles.field + " " + styles.full : styles.field}>
    <label htmlFor={id}>{label}</label>
    {cloneElement(children, { id })}
  </div>;
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); };
  }, []);
  return <dialog ref={ref} aria-labelledby="plan-dialog-title" className={plan.dialog}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className={plan.heading}>
      <h2 id="plan-dialog-title">{title}</h2>
      <Button variant="ghost" size="icon" type="button" aria-label="Fechar" onClick={onClose}><X aria-hidden="true" /></Button>
    </div>
    {children}
  </dialog>;
}

function TaskFields({ task, minutes }: { task?: Task; minutes: number }) {
  const [front, setFront] = useState<Front>(task?.front ?? "enem");
  const [subject, setSubject] = useState(task?.subject ?? "");
  const subjects = Object.entries(SUBJECTS[front]);
  return <>
    <Field label="Título" full><input name="title" required maxLength={160} defaultValue={task?.title} /></Field>
    <Field label="Frente">
      <select name="front" value={front} onChange={event => { setFront(event.target.value as Front); setSubject(""); }}>
        {FRONT_KEYS.map(key => <option key={key} value={key}>{FRONTS[key]}</option>)}
      </select>
    </Field>
    {subjects.length > 0 && <Field label="Assunto ou seção (opcional)">
      <select name="subject" value={subject} onChange={event => setSubject(event.target.value)}>
        <option value="">Selecionar</option>
        {subjects.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </Field>}
    <Field label="Duração estimada (min)"><input type="number" name="estimated_minutes" min={1} max={1440} required defaultValue={task?.estimated_minutes ?? minutes} /></Field>
    <Field label="Prioridade">
      <select name="priority" defaultValue={task?.priority ?? 2}>{Object.entries(PRIORITIES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
    </Field>
    <Field label="Prazo (opcional)"><input name="due_date" type="date" min="1900-01-01" max="9999-12-31" defaultValue={task?.due_date ?? ""} /></Field>
    <Field label="Link para material (opcional)" full><input name="material_url" type="url" maxLength={2048} defaultValue={task?.material_url ?? ""} /></Field>
  </>;
}

function ReviewFields({ today }: { today: string }) {
  return <>
    <Field label="Prova"><select name="exam" required>{EXAMS.map(exam => <option key={exam}>{exam}</option>)}</select></Field>
    <Field label="Assunto"><input name="subject" required maxLength={120} /></Field>
    <Field label="Motivo do erro" full><textarea name="reason" required maxLength={1000} /></Field>
    <Field label="Próxima revisão"><input name="due_date" type="date" min="1900-01-01" max="9999-12-31" defaultValue={today} required /></Field>
    <Field label="Número da questão (opcional)"><input name="question_number" maxLength={80} /></Field>
    <Field label="Link da questão (opcional)" full><input name="question_url" type="url" maxLength={2048} /></Field>
  </>;
}

function MaterialLink({ url, label = "Abrir material" }: { url: string | null; label?: string }) {
  const href = url && materialUrl(url);
  return href ? <a className="text-link" href={href} target="_blank" rel="noopener noreferrer">
    {label} <ExternalLink size={14} aria-hidden="true" /><span className="sr-only"> (nova aba)</span>
  </a> : null;
}

function PlanFields({ dialog, goals, today, open }: {
  dialog: DialogState; goals: Props["goals"]; today: string; open: (dialog: DialogState) => void;
}) {
  switch (dialog.mode) {
    case "new":
    case "edit": {
      const task = dialog.mode === "edit" ? dialog.task : undefined;
      return <>
        <input type="hidden" name="operation" value={dialog.mode === "new" ? "task-new" : "task-edit"} />
        <input type="hidden" name="id" value={dialog.mode === "new" ? dialog.id : dialog.task.id} />
        <TaskFields task={task} minutes={dialog.mode === "new" ? dialog.minutes : 30} />
      </>;
    }
    case "task": {
      const { task } = dialog;
      return <>
        <input type="hidden" name="operation" value={task.completed_on ? "undo" : "complete"} />
        <input type="hidden" name="id" value={task.id} />
        <input type="hidden" name="revision" value={task.revision} />
        <div className={styles.full}>
          <h3 className={plan.taskTitle}>{task.title}</h3>
          <p className={styles.meta}>
            <span>{FRONTS[task.front]}{task.subject && " · " + SUBJECTS[task.front][task.subject]}</span>
            <span>{task.estimated_minutes} min estimados</span><span>Prioridade {PRIORITIES[task.priority].toLowerCase()}</span>
          </p>
          {task.due_date && <p className={styles.muted}>Prazo em {formatCivilDate(task.due_date)}</p>}
          <MaterialLink url={task.material_url} />
        </div>
        {task.completed_on ? <p className={styles.full}>{task.actual_minutes} min concluídos em {formatCivilDate(task.completed_on)}.</p>
          : <>
            <Field label="Tempo real (min)"><input type="number" name="actual_minutes" min={1} max={1440} defaultValue={task.estimated_minutes} required /></Field>
            <div className={plan.editControl}><Button type="button" variant="outline" onClick={() => open({ mode: "edit", task })}>Editar tarefa</Button></div>
          </>}
      </>;
    }
    case "goals":
      return <>
        <input type="hidden" name="operation" value="goals" />
        {FRONT_KEYS.map(front => <Field key={front} label={FRONTS[front] + " (min)"}>
          <input name={front} type="number" min={0} max={10080} defaultValue={goals[front]} required />
        </Field>)}
      </>;
    case "review-new":
      return <>
        <input type="hidden" name="operation" value="review-new" />
        <input type="hidden" name="id" value={dialog.id} />
        <ReviewFields today={today} />
      </>;
    case "reschedule":
      return <>
        <input type="hidden" name="operation" value="review-reschedule" />
        <input type="hidden" name="id" value={dialog.review.id} />
        <input type="hidden" name="source" value={dialog.review.source} />
        <Field label="Nova data" full><input name="due_date" type="date" min="1900-01-01" max="9999-12-31" defaultValue={dialog.review.due_date} required /></Field>
      </>;
  }
}

function ReviewRow({ review, today, mark, reschedule, busy }: {
  review: Review; today: string; mark: () => void; reschedule: () => void; busy: boolean;
}) {
  const status = review.due_date < today ? "Vencida" : review.due_date === today ? "Hoje" : "Agendada";
  return <li className={styles.panel}>
    <p className={styles.kicker}>{review.exam} · {status}</p>
    <h3>{review.subject}</h3>
    <p>{review.reason}</p>
    <p className={styles.meta}><time dateTime={review.due_date}>{formatCivilDate(review.due_date)}</time>
      {review.question_number && <span>Questão {review.question_number}</span>}
    </p>
    {review.source === "sat"
      ? <Link className="text-link" href={"/erros#error-summary-" + review.id}>Ver questão no diário</Link>
      : <MaterialLink url={review.question_url} label="Abrir questão" />}
    <div className={styles.actions}>
      <Button size="sm" variant="outline" onClick={mark} disabled={busy}>Marcar como revisada</Button>
      <Button size="sm" variant="ghost" onClick={reschedule} disabled={busy}>Remarcar</Button>
    </div>
  </li>;
}

export function StudyPlanView({ pending, currentDone, displayedDone, reviews, goals, templateAvailable, today, currentStart, displayedStart }: Props) {
  const router = useRouter();
  const [budget, setBudget] = useState(30);
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const reviewEvents = useRef(new Map<string, string>());
  const recommendation = recommendTask(pending, budget, goals, completedMinutes(currentDone, currentStart), today);
  const actual = completedMinutes(currentDone, currentStart);
  const createShort = () => open({ mode: "new", id: crypto.randomUUID(), minutes: budget });
  const end = datePlus(currentStart, 6);
  const viewingCurrent = displayedStart === currentStart;

  useEffect(() => {
    const checkDate = () => { if (!document.hidden && toStudyDate(new Date()) !== today) router.refresh(); };
    const timer = window.setInterval(checkDate, 60000);
    document.addEventListener("visibilitychange", checkDate);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", checkDate); };
  }, [router, today]);

  function open(value: DialogState) {
    setError("");
    setDialog(value);
  }
  function close() {
    if (!lock.current) {
      setDialog(null);
      setError("");
    }
  }
  async function save(form: FormData) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const result = await savePlanChange(form);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setDialog(null);
      setFeedback(result.message);
      return true;
    } catch {
      setError("A conexão foi interrompida. Tente novamente.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(new FormData(event.currentTarget));
  }
  async function markReviewed(review: Review) {
    let eventId = reviewEvents.current.get(review.id);
    if (!eventId) {
      eventId = crypto.randomUUID();
      reviewEvents.current.set(review.id, eventId);
    }
    const form = new FormData();
    form.set("operation", "review-done");
    form.set("id", review.id);
    form.set("source", review.source);
    form.set("due_date", review.due_date);
    form.set("event_id", eventId);
    if (await save(form)) reviewEvents.current.delete(review.id);
  }
  const task = dialog?.mode === "task" ? dialog.task : null;
  const submitLabel = task ? (task.completed_on ? "Desfazer conclusão" : "Concluir tarefa") : dialog?.mode === "new" ? "Criar tarefa" : "Salvar";

  return <>
    <PageIntro eyebrow="Preparação 2027" title="Plano de estudos" description="Escolha o tempo que tem agora e encaixe a próxima tarefa na sua semana." developmentData={false} />
    <section className={styles.panel + " " + plan.suggestion} aria-labelledby="plan-now">
      <div className={plan.heading}><h2 id="plan-now">O que estudo agora?</h2><Clock3 size={22} aria-hidden="true" /></div>
      <div className={plan.times} role="group" aria-label="Tempo disponível">
        {TIMES.map(minutes => <Button key={minutes} variant={budget === minutes ? "default" : "outline"}
          aria-pressed={budget === minutes} onClick={() => setBudget(minutes)}>{minutes} min</Button>)}
      </div>
      <div aria-live="polite" className={plan.recommendation}>
        {recommendation ? <>
          <p className={styles.kicker}>{FRONTS[recommendation.task.front]} · {recommendation.task.estimated_minutes} min</p>
          <h3>{recommendation.task.title}</h3>
          <p className={styles.muted}>{recommendation.reason}</p>
          <Button className={plan.start} onClick={() => {
            open({ mode: "task", task: recommendation.task });
            const material = recommendation.task.material_url && materialUrl(recommendation.task.material_url);
            if (material) window.open(material, "_blank", "noopener,noreferrer");
          }}>{recommendation.task.material_url ? "Começar e abrir material" : "Começar tarefa"} <ArrowRight size={16} aria-hidden="true" /></Button>
        </> : <>
          <p>Nenhuma tarefa pendente cabe em {budget} min.</p>
          <Button className={plan.start} variant="outline" onClick={createShort}><Plus size={16} aria-hidden="true" /> Criar tarefa curta</Button>
        </>}
      </div>
    </section>

    <div className={plan.notice}>
      {feedback && <p className={styles.feedback} role="status">{feedback}</p>}
      {error && !dialog && <p className={styles.error} role="alert">{error}</p>}
    </div>

    <section aria-labelledby="plan-week">
      <div className={styles.sectionHeading}>
        <div><h2 id="plan-week">Esta semana</h2><p className={styles.muted}>{formatCivilDate(currentStart)} a {formatCivilDate(end)} · segunda a domingo</p></div>
        <Button variant="outline" onClick={() => open({ mode: "goals" })}>Editar metas</Button>
      </div>
      <ul className={styles.panel + " " + plan.goals}>
        {FRONT_KEYS.map(front => <li key={front}>
          <div className={plan.heading}>
            <span id={"plan-goal-" + front}>{FRONTS[front]}</span>
            <span className={styles.muted}>{actual[front]} / {goals[front]} min</span>
          </div>
          <progress aria-labelledby={"plan-goal-" + front} value={Math.min(actual[front], goals[front])} max={goals[front] || 1} />
        </li>)}
        <li className={plan.heading}><strong>Total</strong><strong>{FRONT_KEYS.reduce((sum, front) => sum + actual[front], 0)} / {FRONT_KEYS.reduce((sum, front) => sum + goals[front], 0)} min</strong></li>
      </ul>
    </section>

    <section aria-labelledby="plan-tasks">
      <div className={styles.sectionHeading}>
        <h2 id="plan-tasks">Tarefas pendentes</h2>
        <Button onClick={createShort}><Plus size={16} aria-hidden="true" /> Criar tarefa</Button>
      </div>
      {templateAvailable && <div className={plan.template}>
        <p className={styles.muted}>Comece com 12 horas de tarefas distribuídas entre as cinco frentes.</p>
        <form onSubmit={submit}><input type="hidden" name="operation" value="template" />
          <Button type="submit" variant="outline" disabled={busy}>Carregar minha semana-modelo</Button>
        </form>
      </div>}
      {pending.length ? <ul className={plan.rows}>{pending.toSorted((a, b) =>
        (a.due_date ?? "9999-12-31\uffff").localeCompare(b.due_date ?? "9999-12-31\uffff") || b.priority - a.priority || a.title.localeCompare(b.title, "pt-BR")
      ).map(item => <li key={item.id}>
        <button type="button" onClick={() => open({ mode: "task", task: item })} className={plan.taskRow}>
          <span><strong>{item.title}</strong><small>{FRONTS[item.front]}{item.subject && " · " + SUBJECTS[item.front][item.subject]}{item.due_date && " · " + formatCivilDate(item.due_date)}</small></span>
          <span>{item.estimated_minutes} min <ArrowRight size={15} aria-hidden="true" /></span>
        </button>
      </li>)}</ul> : <p className={styles.muted}>Você ainda não tem tarefas pendentes.</p>}
      <details className={styles.disclosure} open={viewingCurrent ? undefined : true}>
        <summary>Histórico de conclusões</summary>
        <div className={plan.history}>
          <Button variant="outline" size="sm" asChild><Link href={PLAN_PATH + "?semana=" + datePlus(displayedStart, -7)} scroll={false} aria-label="Semana anterior"><ArrowLeft size={16} aria-hidden="true" /></Link></Button>
          <p className={styles.muted}>{formatCivilDate(displayedStart)} a {formatCivilDate(datePlus(displayedStart, 6))}</p>
          {viewingCurrent ? <Button variant="outline" size="sm" disabled aria-label="Próxima semana"><ArrowRight size={16} aria-hidden="true" /></Button>
            : <Button variant="outline" size="sm" asChild><Link href={PLAN_PATH + "?semana=" + datePlus(displayedStart, 7)} scroll={false} aria-label="Próxima semana"><ArrowRight size={16} aria-hidden="true" /></Link></Button>}
        </div>
        {displayedDone.length ? <ul className={plan.rows}>{displayedDone.map(item => <li key={item.id}>
          <button type="button" className={plan.taskRow} onClick={() => open({ mode: "task", task: item })}>
            <span><strong>{item.title}</strong><small>{FRONTS[item.front]} · {formatCivilDate(item.completed_on!)}</small></span>
            <span>{item.actual_minutes} min <ArrowRight size={15} aria-hidden="true" /></span>
          </button>
        </li>)}</ul> : <p className={styles.muted}>Nenhuma conclusão nesta semana.</p>}
      </details>
    </section>

    <section aria-labelledby="plan-reviews">
      <div className={styles.sectionHeading}><h2 id="plan-reviews">Erros para refazer</h2>
        <Button variant="outline" onClick={() => open({ mode: "review-new", id: crypto.randomUUID() })}><Plus size={16} aria-hidden="true" /> Registrar erro</Button>
      </div>
      {reviews.length ? <ul className={styles.grid}>{reviews.map(review => <ReviewRow key={review.source + review.id}
        review={review} today={today} busy={busy} mark={() => void markReviewed(review)} reschedule={() => open({ mode: "reschedule", review })} />)}</ul>
        : <p className={styles.muted}>Nenhuma revisão pendente.</p>}
    </section>

    {dialog && <Dialog title={DialogTitles[dialog.mode]} onClose={close}>
      <form key={dialog.mode} onSubmit={submit}>
        <fieldset className={styles.form} disabled={busy}>
          <PlanFields dialog={dialog} goals={goals} today={today} open={open} />
          <div className={styles.full + " " + plan.controls}>
            <Button type="submit">{busy ? "Salvando…" : submitLabel}</Button>
            {dialog.mode === "edit" && <Button type="button" variant="ghost" onClick={() => open({ mode: "task", task: dialog.task })}>Voltar à tarefa</Button>}
          </div>
        </fieldset>
      </form>
      {error && <p className={styles.error + " " + plan.dialogError} role="alert">{error}</p>}
    </Dialog>}
  </>;
}
