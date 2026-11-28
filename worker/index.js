// FamilyDose cron Worker (owner: Yazeed Aly), runs on Cloudflare Workers (free plan).
//
// Why this exists: Vercel's free plan only runs cron jobs once a day, but reminders must go out
// every few minutes. Cloudflare runs this Worker every 5 minutes (Cron Trigger "*/5 * * * *").
// Each run calls our API's internal job endpoint, which builds the day's doses, marks missed
// doses, and sends reminder and refill emails.
//
// Settings (Cloudflare dashboard > the Worker > Settings > Variables and Secrets):
//   API_URL  (text)    e.g. https://familydose-api.vercel.app   (no slash at the end)
//   JOB_KEY  (secret)  the same JOB_KEY as in the Vercel API project
export default {
  // Called by the Cron Trigger
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runJob(env, controller.cron));
  },

  // Opening the Worker's URL only shows that it is alive; it never runs the job (that needs the secret).
  async fetch() {
    return new Response(JSON.stringify({ worker: 'familydose-cron', schedule: 'every 5 minutes' }), {
      headers: { 'Content-Type': 'application/json' }
    });
  }
};

async function runJob(env, cron) {
  if (!env.API_URL || !env.JOB_KEY) {
    console.error('API_URL or JOB_KEY is not set on this Worker.');
    return;
  }
  const started = Date.now();
  try {
    const response = await fetch(`${env.API_URL.replace(/\/$/, '')}/api/internal/jobs/all`, {
      method: 'POST',
      headers: { 'x-job-key': env.JOB_KEY }
    });
    const body = await response.text();
    // Shows up in Cloudflare dashboard > the Worker > Logs
    console.log(JSON.stringify({ cron, status: response.status, ms: Date.now() - started, result: body.slice(0, 500) }));
  } catch (error) {
    console.error(JSON.stringify({ cron, error: error.message }));
  }
}
