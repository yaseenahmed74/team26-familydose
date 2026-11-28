// Frontend configuration. The ONLY file you edit to point the website at a different API.
// Nothing here is secret: every visitor can read it. Never put DATABASE_URL or any secret key here.
//
// The page picks its API by itself, from the address it was loaded from (same idea as Lab 7):
//   localhost:8080          -> the API on your PC
//   localhost:4566 (Floci)  -> the API Gateway on Floci (infra/services/10-s3-website.sh fills FLOCI_API in)
//   anything else (Vercel)  -> the API on Vercel
const FLOCI_API = '';
const VERCEL_API = 'https://familydose-api.vercel.app/api';

const pageHost = window.location.hostname;
const pagePort = window.location.port;

let API_BASE_URL = VERCEL_API;
if (pagePort === '4566' && FLOCI_API) {
  API_BASE_URL = `${FLOCI_API}/api`;
} else if (['localhost', '127.0.0.1'].includes(pageHost) && pagePort !== '4566') {
  API_BASE_URL = 'http://localhost:3000/api';
}

// Optional Cloudflare Turnstile site key (public). Leave empty to hide the "I am human" check.
const TURNSTILE_SITE_KEY = '';
