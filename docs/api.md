# API Reference

Base URL: `http://localhost:8000/api/v1`
Interactive docs (always current): `http://localhost:8000/docs`

Dates are the user's local calendar day, `YYYY-MM-DD`. "Today" is resolved in
the timezone stored in settings (the frontend syncs the browser's timezone).

## Health
- `GET /health` → `{ "status": "ok" }` (no prefix; liveness)
- `GET /ready` → `{ "status": "ready" }`, or `503` if the database is unreachable

## Sign-in

Everything below `/api/v1` needs a signed-in session, except `/auth/login`
and `/auth/logout`. Without one → `401 {"detail": "Not signed in"}`.
`/health`, `/ready` and `/docs` / `/openapi.json` stay public.

Eos has **one account** and no sign-up endpoint. Make it (or reset its
password, which signs out every device) from the command line:
```sh
docker compose exec backend python -m app.cli create-user --email you@example.com
docker compose exec backend python -m app.cli set-password --email you@example.com
```
The password is asked for (hidden), or read from `$EOS_PASSWORD`, or from the
first line of stdin when not on a terminal.

The session is an `HttpOnly` cookie (`eos_session`, 30 days, renewed when
used; only its SHA-256 is stored). Cookie settings via env:
`SESSION_COOKIE_SECURE` (set `true` behind HTTPS), `SESSION_COOKIE_SAMESITE`
(`lax`; use `none` + secure if the frontend is on another site),
`SESSION_DAYS`.

**Writes need a header:** every `POST`/`PUT`/`PATCH`/`DELETE` under
`/api/v1` must send `X-Eos-Client: 1` (any value), else `403`. Other sites
can't add it without passing CORS, so they can't forge requests (CSRF).

**Guessing is slowed down:** after `LOGIN_MAX_FAILURES` (default 10) failed
sign-ins from one address or for one email within 15 minutes → `429` with
`Retry-After`, until the window passes.

### `POST /auth/login`
`{ "email": "...", "password": "..." }` → `200 { "email": "..." }` and sets
the cookie. Email is trimmed and case-insensitive. Wrong email or password →
`401 {"detail": "Wrong email or password"}` (the same for both).

### `POST /auth/logout`
Ends this device's session and clears the cookie → `204`. Safe when already
signed out.

### `GET /auth/me`
`{ "email": "..." }`, or `401`.

### `POST /auth/password`
`{ "current_password": "...", "new_password": "..." }` (new: 8+ characters) →
`204`. Signs out every *other* device. Wrong current password → `400`.

## Habits

A habit has a goal: do it `target` times per `period` (`"day"` or `"week"`;
weeks are ISO, Mon–Sun). `target: 1, period: "day"` is the classic yes/no
habit. `unit` is a display label for the count (`null` → "times").
A daily goal can run on some weekdays only: `days` lists them (0 = Mon …
6 = Sun; default all). Other days are **rest days**: they don't count toward
day rates or statistics and neither extend nor break a streak (progress logged
on them is kept, just not counted). Weekly goals always have all days.
`created_at`'s date is the habit's **start day** — it only counts toward day
rates from then on.

### `GET /habits?on=YYYY-MM-DD`
Habits active on `on` (default: today) in display order, each with stats
reckoned as of that day. A weekly goal counts only the week's days up to `on`.
An archived habit is left out from its archive day on, but still listed on
earlier days (with `archived_at` set).
```json
[
  {
    "id": "a1b2...",
    "name": "Read",
    "color": "#8b5cf6",
    "icon": "📖",
    "target": 5,
    "period": "day",
    "unit": "pages",
    "days": [0, 1, 2, 3, 4, 5, 6],
    "order": 0,
    "created_at": "2026-12-01T00:00:00Z",
    "archived_at": null,     // set → archived from that day on
    "scheduled_today": true, // false on a rest day (for `on`)
    "done_today": false,     // current period's target met
    "count_today": 3,        // progress in the current day / week-to-date
    "current_streak": 2,     // consecutive met periods (days or weeks)
    "best_streak": 7
  }
]
```

### `GET /habits/summary?from=YYYY-MM-DD&to=YYYY-MM-DD`
Per-day tally for the date-strip rings (max 400 days; `400` if `to < from` or
the range is too wide). Only habits started by that day, not yet archived on
it, and scheduled on it (not a rest day) count — so archiving never changes
past days.
```json
[{ "date": "2026-12-10", "done": 1, "total": 3, "progress": 1.6 }]
```
`done` = habits that met their goal; `progress` = summed partial credit (each
habit adds `min(1, count / target)`). Ring fill = `progress / total`.

### `POST /habits`
```json
{ "name": "Read", "color": "#8b5cf6", "icon": "📖", "target": 5, "period": "day", "unit": "pages", "days": [0, 2, 4] }
```
`target`/`period`/`unit`/`days` are optional (default `1` / `"day"` / `null` /
every day). Starts
today. → `201` with the habit (as above). `422` on invalid input.

### `PATCH /habits/{id}`
Partial update: any of `name`, `color`, `icon`, `target`, `period`, `unit`,
`days`, `order`, `started_on`. `started_on` moves the start day (`400` if in the
future); moving it later deletes progress logged before the new day.
→ `200` with the habit. `404` if not found.

### `PUT /habits/reorder`
`{ "ids": ["<id>", "<id>", ...] }` front-to-back → `200` with the full list.

### `POST /habits/{id}/archive`
Archive from today on: hidden from the list, history kept, earlier days still
count it. Idempotent (keeps the first archive day). → `200` with the habit.

### `POST /habits/{id}/restore`
Un-archive; it goes to the end of the list. → `200` with the habit.

### `POST /habits/{id}/pause`
`{ "until": "YYYY-MM-DD" }` → pauses from today through `until` (inclusive),
e.g. for a holiday. **Paused days are like rest days**: left out of day rates
(rings, summary, statistics) and they neither extend nor break a streak
(progress logged on them is kept, just not counted). For a weekly goal, a week
touched by a pause is skipped unless its goal was met anyway (then it counts).
The app's "Skip today" is simply a pause with `until` = today.
Already paused → the current pause just gets the new end. `400` if `until` is
before today, 365+ days away, or the habit is archived.
Returns the habit (`HabitWithStats`).

### `POST /habits/{id}/resume`
Ends the current pause: today counts again (the pause's end becomes
yesterday; a pause that started today is removed). Idempotent.

Every habit in a response carries `paused_today` (the reckoned day is inside a
pause), `paused_until` (that pause's last day, or `null`) and `pauses` (every
pause, oldest first: `[{ "start": "...", "end": "..." }]`).

**Challenge** (daily goals only): send `"challenge_until": "YYYY-MM-DD"` with
`POST /habits` or `PATCH /habits/{id}` to give the habit a finish line. It runs
from today (a running one keeps its start) through that day; `null` ends it and
the habit goes on. `400` if the day is before today or 366+ days away. Every
habit carries `challenge`: `null` or `{ "start", "end", "met", "due" }` (days
done / days that counted so far, as of the reckoned day). Once it is over,
later days are treated as paused until the user keeps going (`null` — the days
in between become a pause) or archives it (as of the day after the end).

### `GET /habits/archived`
Archived habits, most recently archived first, with stats as of today.

### `DELETE /habits/{id}`
Delete forever → `204`. Deletes its progress history too. `404` if not found.
(The app only offers this from the archive.)

## Completions (per-day progress)

### `PUT /habits/{id}/completions/{date}`
`{ "count": 3 }` — set that day's count (absolute, idempotent; `0` clears the
day; max `999`). Logging progress on a day before the habit's start moves the
start back to that day. → `204`. `404` if the habit is missing, `422` on a bad
date or count.

### `GET /habits/{id}/completions?from=YYYY-MM-DD&to=YYYY-MM-DD`
Each day with progress, oldest first (`from`/`to` optional). → `200`
```json
[{ "date": "2026-12-01", "count": 2 }, { "date": "2026-12-02", "count": 5 }]
```

## Notes (one short note per habit per day)

Kept separately from completions: clearing a day's count never loses its note,
and a note can sit on a day with no progress. Deleted with the habit.

### `PUT /habits/{id}/notes/{date}`
`{ "text": "5 km, felt easy", "replaces": "" }` (max 4000 chars, trimmed; the
app's editor stops at 500). → `200`
`{ "date": "2026-12-08", "text": "5 km, felt easy" }`. Empty text deletes the
day's note → `204`. Idempotent. `404` if the habit is missing.

`replaces` (optional) is the note the writer saw for that day, `""` for none.
If a different note is stored by now (the write was made offline, or another
device was faster), nothing is lost: the stored note is kept and the new text
goes below it, after a blank line. Left out → plain overwrite.

### `GET /habits/{id}/notes?from=YYYY-MM-DD&to=YYYY-MM-DD`
The habit's notes, newest day first (`from`/`to` optional).
→ `200` `[{ "date": "2026-12-09", "text": "rainy" }, ...]`

## Mood (one face per day)

### `GET /mood`
Every day with a mood, oldest first: `[{ "date": "2026-12-13", "mood": 4 }]`
(1 = awful … 5 = great).

### `PUT /mood/{date}`
`{ "mood": 1-5 }`, or `null` to clear the day. Idempotent → `204`. `400` for a
day that hasn't happened yet.

### `GET /mood/insights`
Average mood on days each habit was done and on days it was due but not done,
over finished days, biggest lift first:
`{ "days": 20, "needed": 14, "habits": [{ "id", "name", "icon", "color",
"done": 4.2, "not_done": 3.1, "done_days": 12, "not_done_days": 8 }] }`.
`habits` stays empty below `needed` days; a habit is left out with fewer than 5
days on either side. It shows what goes together, not what causes what.

## Weekly review

### `GET /review/week?start=YYYY-MM-DD`
One finished week (Mon–Sun). `start` is its Monday; default: the last finished
week. `400` if it isn't a Monday or the week isn't over. Same math as `/stats`.
```json
{ "start": "2026-11-30", "end": "2026-12-06",
  "earliest": "2026-10-05", "latest": "2026-11-30",
  "rate": 0.82, "previous_rate": 0.74,
  "days": [{ "date": "2026-11-30", "rate": 0.5 }],
  "habits": [{ "id": "…", "name": "Run", "icon": "🏃", "color": "#f59e0b",
               "target": 1, "period": "day", "unit": null,
               "rate": 0.8, "met": 4, "due": 5, "streak": 2,
               "days": [{ "date": "2026-11-30", "count": 1, "due": true }] }],
  "notes": [{ "habit_id": "…", "date": "2026-12-01", "text": "hills" }] }
```
`met`/`due` are days for a daily goal, 1 or 0 out of 1 for a weekly goal.
`rate` is `null` for a habit that was off all week. `streak` is as of that
Sunday night.

## Statistics

### `GET /stats`
Everything the Statistics screen shows, for all habits (archived included):
```json
{
  "today": "2026-12-10",
  "overall": { "rate_30d": 0.2, "rate_all": 0.22,
               "weekly":  [{ "start": "2026-06-15", "rate": null }, ...],   // 26 ISO weeks
               "monthly": [{ "start": "2026-01-01", "rate": 0.4 }, ...],    // 12 months
               "weekdays": [{ "weekday": 0, "rate": 0.6, "days": 23 }, ...] },// Mon..Sun
  "year": [{ "date": "2026-01-01", "rate": null }, ...],  // 1st of month 11 months ago → today
  "habits": [{ "id": "...", "name": "...", "...": "...",
               "rate_30d", "rate_all", "weekly", "monthly", "weekdays",
               "started_on", "total_count", "met", "current_streak", "best_streak",
               "best_month": { "month": "2026-11-01", "met": 13 } }]
}
```
Rules: a rate is Σ credit / Σ habit-days, with the rings' partial credit
(`min(1, count / target)`), counting a habit from its start day until its
archive day. Rates use completed days (through yesterday) and give a weekly
goal's days the week's final credit (a met week = 100%). `year` uses the
rings' day-by-day credit and includes today, so each day equals the summary's
`progress / total`. `weekdays` covers daily goals only (`null` for a
weekly-goal habit). Rates are `null` where there are no habit-days.

## Backup

### `GET /backup/export`
Download a full backup (attachment `eos-backup-YYYY-MM-DD.json`): every habit
(archived too) with its goal, `days`, `started_on`, `archived_on`, every day's
count, every note and every pause (`pauses`, optional — older files have none). No IDs.
```json
{ "format": "eos-backup", "version": 1, "exported_at": "...", "timezone": "Europe/Berlin",
  "habits": [{ "name": "Run", "icon": "🏃", "color": "#38bdf8", "target": 5, "period": "day",
               "unit": "km", "days": [0, 2, 4], "order": 0, "started_on": "2026-11-01",
               "archived_on": null,
               "completions": [{ "date": "2026-11-04", "count": 3 }],
               "notes": [{ "date": "2026-11-04", "text": "hills" }] }] }
```

### `GET /backup/export.csv`
Spreadsheet export: one row per habit-day with a count or a note —
`habit,date,count,target,period,unit,note,archived` (UTF-8 with BOM, CRLF).

### `POST /backup/import`
Body: a backup (as above). **Adds** its habits — never deletes or overwrites.
A habit with the same name and `started_on` as an existing one is skipped, so
importing the same file twice adds nothing. Validated as a whole first (`422`
on any problem) and applied all-or-nothing.
→ `200` `{ "imported": 2, "skipped": ["Run"], "completions": 40, "notes": 3 }`

## Settings

- `GET /settings` → `{ "timezone": "Asia/Tehran" }`
- `PATCH /settings` with `{ "timezone": "<IANA name>" }` → the updated settings
