/**
 * Reproduce admin data crashes against production Supabase without Next.js wrappers.
 * Run: node --env-file=.env.production.local scripts/repro-admin-crash.mjs
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const supabase = createClient(url, key, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function check(name, fn) {
  process.stdout.write(`\n=== ${name} ===\n`);
  try {
    await fn();
    console.log("OK");
  } catch (error) {
    console.error("THREW:", error);
    if (error?.stack) console.error(error.stack);
  }
}

await check("purchases with product_slug", async () => {
  const { data, error } = await supabase
    .from("purchases")
    .select(
      "id, user_id, assessment_id, customer_email, amount_cents, currency, status, purchased_at, product_slug"
    )
    .eq("status", "completed")
    .limit(5);
  if (error) throw new Error(error.message);
  console.log("rows", data?.length ?? 0);
});

await check("purchases without product_slug", async () => {
  const { data, error } = await supabase
    .from("purchases")
    .select(
      "id, user_id, assessment_id, customer_email, amount_cents, currency, status, purchased_at"
    )
    .eq("status", "completed")
    .limit(5);
  if (error) throw new Error(error.message);
  console.log("rows", data?.length ?? 0);
});

await check("plan_instances", async () => {
  const { data, error } = await supabase
    .from("plan_instances")
    .select(
      "id, user_id, purchase_id, assessment_id, status, current_focus_day, completion_percentage, completed_required_tasks, total_required_tasks, completed_at, updated_at, plan_summary"
    )
    .limit(5);
  if (error) throw new Error(error.message);
  console.log("rows", data?.length ?? 0);
});

await check("assessments", async () => {
  const { data, error } = await supabase
    .from("assessments")
    .select("id, email, full_name, analysis")
    .limit(5);
  if (error) throw new Error(error.message);
  console.log("rows", data?.length ?? 0);
});

await check("email_deliveries", async () => {
  const { data, error } = await supabase.from("email_deliveries").select("*").limit(5);
  if (error) throw new Error(error.message);
  console.log("rows", data?.length ?? 0);
});

await check("admin_customer_notes", async () => {
  const { data, error } = await supabase.from("admin_customer_notes").select("*").limit(5);
  if (error) throw new Error(error.message);
  console.log("rows", data?.length ?? 0);
});

await check("admin_customer_tags", async () => {
  const { data, error } = await supabase.from("admin_customer_tags").select("*").limit(5);
  if (error) throw new Error(error.message);
  console.log("rows", data?.length ?? 0);
});

await check("profiles", async () => {
  const { data, error } = await supabase.from("profiles").select("id, full_name, email").limit(5);
  if (error) throw new Error(error.message);
  console.log("rows", data?.length ?? 0);
});

await check("creator_applications", async () => {
  const { data, error } = await supabase.from("creator_applications").select("*").limit(5);
  if (error) throw new Error(error.message);
  console.log("rows", data?.length ?? 0);
});

await check("partner_inquiries", async () => {
  const { data, error } = await supabase.from("partner_inquiries").select("*").limit(5);
  if (error) throw new Error(error.message);
  console.log("rows", data?.length ?? 0);
});

await check("contact_inquiries", async () => {
  const { data, error } = await supabase.from("contact_inquiries").select("*").limit(5);
  if (error) throw new Error(error.message);
  console.log("rows", data?.length ?? 0);
});

await check("content_idea_progress", async () => {
  const { data, error } = await supabase
    .from("content_idea_progress")
    .select("planned, filmed, edited, posted")
    .limit(5);
  if (error) throw new Error(error.message);
  console.log("rows", data?.length ?? 0);
});

await check("learning_insight_responses", async () => {
  const { data, error } = await supabase
    .from("learning_insight_responses")
    .select("id, day_number, prompt, response, created_at")
    .limit(5);
  if (error) throw new Error(error.message);
  console.log("rows", data?.length ?? 0);
});

await check("plan_task_completions + join plan_day_tasks", async () => {
  const { data, error } = await supabase
    .from("plan_task_completions")
    .select("plan_day_task_id, status, user_id, plan_day_tasks(title, is_required)")
    .eq("status", "completed")
    .limit(5);
  if (error) throw new Error(error.message);
  console.log("rows", data?.length ?? 0, JSON.stringify(data?.[0] ?? null));
});

await check("auth.admin.listUsers", async () => {
  const { data, error } = await supabase.auth.admin.listUsers({ page: 1, perPage: 5 });
  if (error) throw new Error(error.message);
  console.log("users", data.users.length);
});

console.log("\nDone.");
