# API Reference

Base URL: `http://localhost:8000/api/v1`
Interactive docs (always current): `http://localhost:8000/docs`

Dates are the user's local calendar day, `YYYY-MM-DD`. "Today" is resolved in
the timezone stored in settings (the frontend syncs the browser's timezone).

## Health
- `GET /health` → `{ "status": "ok" }` (no prefix; liveness)
- `GET /ready` → `{ "status": "ready" }`, or `503` if the database is unreachable

## Habits

A habit has a goal: do it `target` times per `period` (`"day"` or `"week"`;
weeks are ISO, Mon–Sun). `target: 1, period: "day"` is the classic yes/no
habit. `unit` is a display label for the count (`null` → "times").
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
    "order": 0,
    "created_at": "2026-12-01T00:00:00Z",
    "archived_at": null,     // set → archived from that day on
    "done_today": false,     // current period's target met
    "count_today": 3,        // progress in the current day / week-to-date
    "current_streak": 2,     // consecutive met periods (days or weeks)
    "best_streak": 7
  }
]
```

### `GET /habits/summary?from=YYYY-MM-DD&to=YYYY-MM-DD`
Per-day tally for the date-strip rings (max 400 days; `400` if `to < from` or
the range is too wide). Only habits started by that day, and not yet archived
on it, count — so archiving never changes past days.
```json
[{ "date": "2026-12-10", "done": 1, "total": 3, "progress": 1.6 }]
```
`done` = habits that met their goal; `progress` = summed partial credit (each
habit adds `min(1, count / target)`). Ring fill = `progress / total`.

### `POST /habits`
```json
{ "name": "Read", "color": "#8b5cf6", "icon": "📖", "target": 5, "period": "day", "unit": "pages" }
```
`target`/`period`/`unit` are optional (default `1` / `"day"` / `null`). Starts
today. → `201` with the habit (as above). `422` on invalid input.

### `PATCH /habits/{id}`
Partial update: any of `name`, `color`, `icon`, `target`, `period`, `unit`,
`order`, `started_on`. `started_on` moves the start day (`400` if in the
future); moving it later deletes progress logged before the new day.
→ `200` with the habit. `404` if not found.

### `PUT /habits/reorder`
`{ "ids": ["<id>", "<id>", ...] }` front-to-back → `200` with the full list.

### `POST /habits/{id}/archive`
Archive from today on: hidden from the list, history kept, earlier days still
count it. Idempotent (keeps the first archive day). → `200` with the habit.

### `POST /habits/{id}/restore`
Un-archive; it goes to the end of the list. → `200` with the habit.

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

## Settings

- `GET /settings` → `{ "timezone": "Asia/Tehran" }`
- `PATCH /settings` with `{ "timezone": "<IANA name>" }` → the updated settings
