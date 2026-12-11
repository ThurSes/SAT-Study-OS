"use server";

import { revalidatePath } from "next/cache";
import { createClient, getIdentity } from "@/lib/supabase/server";
import { reviewError } from "@/features/workspace/actions";
import { isUuid } from "@/features/workspace/validation";
import { EXAMS, FRONT_KEYS, PLAN_PATH, SUBJECTS, materialUrl, validPlanDate, type Front } from "./model";

const fail = (message: string) => ({ ok: false as const, message });
function field(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}
function integer(value: string, min: number, max: number) {
  const result = /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(result) && result >= min && result <= max ? result : null;
}

export async function savePlanChange(form: FormData) {
  if (!(form instanceof FormData)) return fail("Dados inválidos.");
  const user = await getIdentity();
  if (!user) return fail("Entre novamente para salvar no seu plano.");

  try {
    const db = await createClient();
    const operation = field(form, "operation");
    const id = field(form, "id");
    const date = field(form, "due_date");
    let saved = false;
    let message = "Alteração salva.";

    if (operation === "task-new" || operation === "task-edit") {
      const title = field(form, "title");
      const front = field(form, "front") as Front;
      const subject = field(form, "subject");
      const estimated_minutes = integer(field(form, "estimated_minutes"), 1, 1440);
      const priority = integer(field(form, "priority"), 1, 3);
      const link = field(form, "material_url");
      const material_url = link ? materialUrl(link) : null;
      if (!isUuid(id) || !title || title.length > 160 || !FRONT_KEYS.includes(front)
          || (subject && !Object.hasOwn(SUBJECTS[front], subject))
          || estimated_minutes === null || priority === null || (date && !validPlanDate(date))
          || (link && !material_url)) {
        return fail("Revise o título, a frente, a duração e o prazo. Use um endereço HTTP ou HTTPS para o material.");
      }
      const values = { title, front, subject: subject || null, estimated_minutes, priority, due_date: date || null, material_url };
      const result = operation === "task-new"
        ? await db.from("study_plan_tasks").upsert({ id, ...values }, { onConflict: "id", ignoreDuplicates: true })
        : await db.from("study_plan_tasks").update(values).eq("user_id", user.id).eq("id", id)
          .is("completed_on", null).select("id").maybeSingle();
      if (operation === "task-new" && !result.error) {
        const existing = await db.from("study_plan_tasks").select("id").eq("user_id", user.id).eq("id", id).maybeSingle();
        saved = Boolean(existing.data);
      } else saved = !result.error && Boolean(result.data);
      message = operation === "task-new" ? "Tarefa criada." : "Tarefa atualizada.";
    } else if (operation === "complete" || operation === "undo") {
      const minutes = operation === "complete" ? integer(field(form, "actual_minutes"), 1, 1440) : null;
      const revision = integer(field(form, "revision"), 0, 2147483646);
      if (!isUuid(id) || revision === null || (operation === "complete" && minutes === null)) {
        return fail("Informe um tempo real de 1 a 1440 minutos.");
      }
      const result = await db.rpc("study_plan_complete", { p_id: id, p_revision: revision, p_minutes: minutes });
      if (!result.error && !result.data) {
        revalidatePath(PLAN_PATH);
        return fail("A tarefa mudou. Abra a versão atual antes de confirmar novamente.");
      }
      saved = !result.error && result.data === true;
      message = operation === "complete" ? "Tarefa concluída. Tempo registrado." : "Conclusão desfeita.";
    } else if (operation === "goals") {
      const goals = Object.fromEntries(FRONT_KEYS.map(front => [front, integer(field(form, front), 0, 10080)]));
      if (Object.values(goals).some(goal => goal === null)) return fail("Use metas inteiras de 0 a 10080 minutos.");
      const result = await db.from("study_plan_settings").upsert({ user_id: user.id, ...goals });
      saved = !result.error;
      message = "Metas semanais salvas.";
    } else if (operation === "template") {
      const result = await db.rpc("study_plan_load_template");
      if (!result.error && !result.data) {
        revalidatePath(PLAN_PATH);
        return fail("A semana-modelo já foi carregada ou o plano já tem tarefas.");
      }
      saved = !result.error && result.data === true;
      message = "Semana-modelo carregada.";
    } else if (operation === "review-new") {
      const exam = field(form, "exam");
      const subject = field(form, "subject");
      const reason = field(form, "reason");
      const question_number = field(form, "question_number");
      const link = field(form, "question_url");
      const question_url = link ? materialUrl(link) : null;
      if (!isUuid(id) || !EXAMS.some(value => value === exam) || !subject || subject.length > 120
          || !reason || reason.length > 1000 || question_number.length > 80 || !validPlanDate(date) || (link && !question_url)) {
        return fail("Informe prova, assunto, motivo e data válidos. Use HTTP ou HTTPS para o link da questão.");
      }
      const result = await db.from("study_plan_reviews").upsert({
        id, exam, subject, reason, question_number: question_number || null, question_url, due_date: date,
      }, { onConflict: "id", ignoreDuplicates: true });
      if (!result.error) {
        const existing = await db.from("study_plan_reviews").select("id").eq("user_id", user.id).eq("id", id).maybeSingle();
        saved = Boolean(existing.data);
      }
      message = "Erro registrado na fila de revisão.";
    } else if (operation === "review-done" || operation === "review-reschedule") {
      const source = field(form, "source");
      if (!isUuid(id) || !["sat", "manual"].includes(source)) return fail("Revisão inválida.");
      if (operation === "review-reschedule" && !validPlanDate(date)) return fail("Informe uma data válida para a revisão.");
      if (source === "sat" && operation === "review-done") {
        const eventId = field(form, "event_id");
        if (!isUuid(eventId)) return fail("Revisão inválida.");
        saved = (await reviewError(id, eventId)).ok;
      } else if (source === "sat") {
        const result = await db.rpc("study_plan_reschedule_sat_error", { p_id: id, p_date: date });
        saved = !result.error && result.data === true;
        if (saved) revalidatePath("/erros");
      } else {
        const values = operation === "review-done" ? { reviewed_at: new Date().toISOString() } : { due_date: date, reviewed_at: null };
        const query = db.from("study_plan_reviews").update(values).eq("id", id).eq("user_id", user.id);
        const result = await (operation === "review-done" ? query.is("reviewed_at", null).eq("due_date", date) : query)
          .select("id").maybeSingle();
        saved = !result.error && Boolean(result.data);
      }
      message = operation === "review-done" ? "Revisão registrada." : "Revisão remarcada.";
    } else {
      return fail("Ação inválida.");
    }

    if (!saved) return fail("Não foi possível confirmar a alteração. Atualize o plano ou tente novamente.");
    revalidatePath(PLAN_PATH);
    return { ok: true as const, message };
  } catch {
    return fail("Não foi possível confirmar a alteração. Tente novamente.");
  }
}
