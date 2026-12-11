# Browser tests (Playwright)

They drive the **production build** (`vite preview` on :5174) against a real
backend and Postgres — a **throwaway** one: API on **:8011**, database
**`eos_e2e`**. Every test deletes all habits first, so never point them at the
dev app (`api.ts` refuses ports 8000/8010).

```sh
# once per session (dev stack's db must be up):
frontend/e2e/start-api.sh
# run (builds the app first):
pnpm --dir frontend e2e            # all, phone (390px) + desktop
pnpm --dir frontend e2e --project=phone -g archive
```

`start-api.sh` also creates the test account (`e2e@eos.test`, see `api.ts`).
Every test's browser signs in with its own session; a test that needs to be
signed out uses `test.use({ signedIn: false })`.

CI runs the same suite (`.github/workflows/ci.yml`, job "Browser tests").
Unit tests (pure logic) are separate: `pnpm --dir frontend test`.
