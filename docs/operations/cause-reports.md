# Cause reports

Cause reports are private records submitted by signed-in, non-anonymous users. Apply web/supabase/migrations/20261130120000_cause_reports.sql before enabling the endpoint. It creates a private report table, a status audit log, a rate limit, and the campaign-report-evidence bucket configuration. It does not change existing app_feedback rows or behavior.

The API fails closed until Supabase Auth, the Supabase service role, the migration, and the private bucket are available. The bucket must be private, accept JPG/PNG/WebP, and keep the 2 MiB per-object limit. Evidence is decoded and re-encoded as JPEG before storage, which removes image metadata such as GPS coordinates. Report text and evidence paths are never returned from the reporter status endpoint.

Moderators sign in on admin.salapi.app with an account in the existing SALAPI_ADMIN_USER_IDS allowlist. The server-rendered inbox is at `/?section=cause-reports`; the private list, status, and evidence APIs use the same host and moderator gate. Status changes follow received → under_review → resolved or received → under_review → no_action; the database records each transition. Reporters can read their own status from GET /api/cause-reports.

On a Cause v5 cause (`v5-N`) the status also stops money: from `under_review` until the report is closed no withdrawal goes out, with no day limit, and any open report holds the proof, so the fee and tips, for at most 23 days from the oldest one still open ([rules 22 and 23](cause-v5-money-rules.md)). Fee and tips a proof already unlocked can still be moved to the organizer's Personal wallet, but during a review not to an exchange (rule 29). A report from before that cause's launch holds nothing: every contract counts its causes from 1 again, so it is about another cause. The inbox says which of these applies beside the status buttons, and the daily digest names the causes a report holds money on.

Closing a report sets its evidence purge time to 90 days later. The daily cause-report-retention workflow calls /api/cron/cause-report-retention with the same ARISAN_CRON_SECRET used by the existing cron workflows; the app's CRON_SECRET must match it. The job removes private objects first, then clears their paths and appends a purge event; it drains full batches in one run. Re-running after a partial failure is safe, and it retains report text, status, and audit events.

No Supabase migration was applied and no deployment was performed as part of this change.
