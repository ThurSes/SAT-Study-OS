import "server-only";
import { questionSkills } from "@/features/questions/catalog";
import { SECTION_LABELS } from "@/lib/sat/taxonomy";
import { createClient } from "@/lib/supabase/server";
import type { ErrorRecord } from "@/types/domain";
import { alreadyReviewed, datePlus, DEFAULT_GOALS, sortReviews, type Review, type Task } from "./model";

const TASK_COLUMNS = "id,title,front,subject,estimated_minutes,priority,due_date,material_url,completed_on,actual_minutes,revision";
const CAUSES: Record<ErrorRecord["cause"], string> = {
  concept: "Conteúdo", reading: "Interpretação", attention: "Falta de atenção", unknown: "Motivo a identificar",
};
const PAGE_SIZE = 500;

async function readPages<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await read(from, from + PAGE_SIZE - 1);
    if (error || !data) throw new Error("Não foi possível carregar o plano de estudos.");
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
}

export async function readPlan(userId: string, currentStart: string, displayedStart: string) {
  const db = await createClient();
  const tasks = () => db.from("study_plan_tasks").select(TASK_COLUMNS).eq("user_id", userId);
  const completed = (start: string) => readPages((from, to) => tasks()
    .gte("completed_on", start).lte("completed_on", datePlus(start, 6))
    .order("completed_on", { ascending: false }).order("id").range(from, to));
  const current = completed(currentStart);
  const [settings, pending, currentDone, displayedDone, manual, sat] = await Promise.all([
    db.from("study_plan_settings").select("enem,sat,computing,det,obmep,template_loaded").eq("user_id", userId).maybeSingle(),
    readPages((from, to) => tasks().is("completed_on", null).order("id").range(from, to)),
    current,
    displayedStart === currentStart ? current : completed(displayedStart),
    readPages((from, to) => db.from("study_plan_reviews")
      .select("id,exam,subject,reason,question_number,question_url,due_date,reviewed_at")
      .eq("user_id", userId).is("reviewed_at", null).order("due_date").order("id").range(from, to)),
    readPages((from, to) => db.from("sat_errors")
      .select("id,skill_id,cause,reflection,review_due_date,plan_review_scheduled_at,sat_error_reviews(reviewed_at)")
      .eq("user_id", userId).order("review_due_date").order("id")
      .order("reviewed_at", { referencedTable: "sat_error_reviews", ascending: false })
      .limit(1, { referencedTable: "sat_error_reviews" }).range(from, to)),
  ]);
  if (settings.error) throw new Error("Não foi possível carregar as metas de estudo.");
  const reviews = sortReviews([
    ...manual.map((row): Review => ({ ...row, source: "manual", reviewed: false })),
    ...sat.map((row): Review => {
      const skill = questionSkills.find(item => item.id === row.skill_id);
      const cause = CAUSES[row.cause as ErrorRecord["cause"]] ?? "Motivo a identificar";
      return {
        id: row.id, source: "sat", exam: "SAT",
        subject: skill ? SECTION_LABELS[skill.section] + " · " + skill.name : "Questão do diário",
        reason: row.reflection ? cause + " · " + row.reflection : cause,
        question_number: null, question_url: null, due_date: row.review_due_date,
        reviewed: alreadyReviewed(row.sat_error_reviews[0]?.reviewed_at, row.plan_review_scheduled_at),
      };
    }),
  ]).filter(review => !review.reviewed);
  const goals = settings.data
    ? { enem: settings.data.enem, sat: settings.data.sat, computing: settings.data.computing, det: settings.data.det, obmep: settings.data.obmep }
    : DEFAULT_GOALS;
  let templateAvailable = false;
  if (!settings.data?.template_loaded && pending.length === 0 && currentDone.length === 0) {
    const existing = await tasks().limit(1);
    if (existing.error) throw new Error("Não foi possível verificar as tarefas existentes.");
    templateAvailable = existing.data.length === 0;
  }
  return {
    goals, templateAvailable,
    pending: pending as Task[], currentDone: currentDone as Task[], displayedDone: displayedDone as Task[], reviews,
  };
}
