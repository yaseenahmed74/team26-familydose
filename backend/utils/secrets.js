// Loads the app's secrets from AWS Secrets Manager (Floci/AWS deployment).
//
// On Vercel and on your PC the secrets are normal environment variables (.env / Vercel settings).
// On Lambda we only give the function SECRET_ID=familydose/config. At the first request
// ("cold start") this reads that secret once and copies its values into process.env, so the
// rest of the code works the same everywhere. The Lambda's IAM role allows reading only this secret.
//
// Secret value (JSON): { "DATABASE_URL": "...", "JOB_KEY": "...", "RESEND_API_KEY": "..." }
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');

let loaded = false;

async function loadSecrets() {
  const secretId = process.env.SECRET_ID;
  if (loaded || !secretId) return;
  const client = new SecretsManagerClient({});
  const result = await client.send(new GetSecretValueCommand({ SecretId: secretId }));
  const values = JSON.parse(result.SecretString || '{}');
  for (const [key, value] of Object.entries(values)) {
    // A value set directly on the function wins over the secret.
    if (value && !process.env[key]) process.env[key] = String(value);
  }
  loaded = true;
  console.log(JSON.stringify({ secrets: 'loaded from Secrets Manager', secretId, keys: Object.keys(values) }));
}

module.exports = { loadSecrets };
