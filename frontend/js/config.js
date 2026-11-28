// Frontend configuration. The ONLY file you edit to point the website at a different API.
// Nothing here is secret: every visitor can read it. Never put DATABASE_URL or any secret key here.
const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);

// After deploying the API (see docs/deployment.md), replace YOUR-API-PROJECT with its Vercel domain.
const API_BASE_URL = isLocal
  ? 'http://localhost:3000/api'
  : 'https://YOUR-API-PROJECT.vercel.app/api';

// Optional Cloudflare Turnstile site key (public). Leave empty to hide the "I am human" check.
const TURNSTILE_SITE_KEY = '';
