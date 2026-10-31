// Cloudflare Worker with a Cron Trigger (every 5 minutes).
// Calls the API's internal job endpoint. JOB_KEY and API_URL are Worker secrets/variables.
export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      fetch(`${env.API_URL}/api/internal/jobs/reminders`, {
        method: 'POST',
        headers: { 'x-job-key': env.JOB_KEY }
      })
    );
  }
};
