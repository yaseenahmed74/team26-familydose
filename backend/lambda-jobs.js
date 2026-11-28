// Scheduled job Lambda (owner: Yazeed Aly). Used on the Floci/AWS deployment.
//
// On Vercel the Cloudflare Worker calls POST /api/internal/jobs/all every 5 minutes.
// On Floci/AWS an EventBridge rule ("familydose-every-5-minutes", rate(5 minutes)) calls this
// function directly instead, so no HTTP call and no job key are needed: only EventBridge is
// allowed to invoke it (lambda add-permission in infra/services/09-eventbridge.sh).
//
// Lambda setting: handler = lambda-jobs.handler
const { loadSecrets } = require('./utils/secrets');

module.exports.handler = async (event) => {
  await loadSecrets();
  const { runJob } = require('./services/adherenceService');
  const job = (event && event.job) || 'all';   // EventBridge sends { "job": "all" } as the input
  const result = await runJob(job);
  console.log(JSON.stringify({ trigger: 'eventbridge', result }));
  return result;
};
