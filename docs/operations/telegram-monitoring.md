# Telegram monitoring

Since 10 December 2026 (owner request, after Catatu's feedback and digest guides), the team hears about Salapi on Telegram:

| Message | When | Source |
|---|---|---|
| Feedback (bug, idea, rating, D4 cause feedback or report) | Right after it is saved | `app/feedback-actions.ts` |
| Cause report (Cause v1/v2 Report) | Right after it is received | `lib/server/causeReports.ts` |
| Daily digest | 08.00 WIB | Vercel Cron (`web/vercel.json`) → `/api/cron/daily-digest` → `lib/server/dailyDigest.ts` |

Uncaught page errors on salapi.app are stored in `app_error_logs` (`components/ErrorReporter.tsx` → `POST /api/client-errors`) and counted in the digest. Each digest is also stored in `monitoring_digests`. Both tables are service-role only, and error rows older than 90 days are deleted by the digest run.

## Setup (once)

1. In Telegram, open **@BotFather**, send `/newbot`, and copy the bot token.
2. Send any message to the new bot (or add it to the team group), then open `https://api.telegram.org/bot<token>/getUpdates` and copy `chat.id`. A group ID starts with `-`.
3. In Vercel, project `salapi`, **Production** environment only, add `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`, then redeploy the latest Production build. Preview must not hold them; the code refuses to send from Preview anyway.
4. Run the **Daily digest** workflow once from GitHub Actions (`workflow_dispatch`). Its log should end with `Telegram: sent`.

Without the two variables nothing is sent and nothing fails: feedback and reports are still saved, and the workflow warns `not configured`.

## Checking

- Figures behind a digest: `select created_at, telegram_ok, stats from public.monitoring_digests order by created_at desc limit 14;`
- Top errors of the last day: `select message, app_build, count(*) from public.app_error_logs where created_at > now() - interval '24 hours' group by 1, 2 order by 3 desc limit 20;`
- The digest has a one-hour cooldown: a second run within the hour sends nothing (`telegram: skipped`).

## Rules

- Messages carry the Salapi username, never the email. The digest carries counts, error messages and the ids of causes an open report holds, never what a report says or who sent it.
- A held cause is named with the days left until day 23. On a Cause v5 cause a report holds the fee and tips that wait for a proof, and "penarikan dihentikan" means the team's review also stops its withdrawals. That stop has no day limit: it ends when the report is closed. A cause with nothing waiting for a proof is named only while a review stops it, and "yang sudah dibuka bukti tetap bisa diklaim ke Personal" is money no report holds; a review only stops it from going to an exchange.
- Data that could not be read shows "belum tersedia", never 0.
- Every figure is Stellar Testnet.
