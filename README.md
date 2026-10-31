# FamilyDose: Family Medication Schedule (Team 26)

Introduction to Cloud Computing (25CSCI37H), Group Project.

Families track medicines per member with dose times, duration and refill dates.
Reminders and a daily checklist show what was taken and what was missed.

## Structure
- `frontend/` HTML, CSS and JavaScript (deployed on Vercel)
- `backend/` Node.js + Express REST API (Vercel Function) with Neon Postgres
- `worker/` Cloudflare Worker cron job (reminders and missed doses every 5 minutes)

## Services and owners
| Service | Owner |
| --- | --- |
| Family & Member Management | Yaseen Ahmed |
| Medication & Refill Management | Ahmed Yasser |
| Reminder & Adherence | Yazeed Aly |
