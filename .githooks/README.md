# Git hooks (shared)

These hooks are version-controlled and activated via `core.hooksPath`.

**After cloning, every teammate runs this once:**

```
git config core.hooksPath .githooks
```

(That points Git at this folder instead of the local, un-shared `.git/hooks/`.)

## `pre-commit` — secret / dotenv safety net

Blocks a commit (exit 1) if it stages:

- any **dotenv** file — `.env`, `.env.local`, `web/.env.local`, `.env.local.bak`, `prod.env`, etc. Templates (`.env.example`, `.env.sample`, `.env.template`) are allowed, and code such as `env.ts` is read line by line instead.
- any **added line** containing an obvious secret: a Stellar secret key (`S…` 56-char base32), a JWT / Supabase service-role token (`eyJ…`), or a `WALLET_ENC_KEY=<base64>` assignment.

A bare `process.env.WALLET_ENC_KEY` reference in code, or base64 in a test, does **not** trigger it. It's a safety net on top of `.gitignore`.

When something under `web/` is staged, it also runs `web/scripts/check-money-path.mjs` (about 0.1 s) and blocks the commit if an amount passes through floating point. It reads the files on disk, not what is staged, so a half-staged file is judged by its version on disk. Without `node` it says that this was not checked and lets the commit through; the `money-path-integrity` job in CI checks it again.

## The same rules in CI

The `secret-scan` job runs the same script over every commit of a pull request, commit messages and file names included, so a hook that is missing, outdated or bypassed does not let a secret through. The same command works on a laptop: `bash .githooks/pre-commit origin/main HEAD` (exit 0 clean, 1 found, 2 could not scan).

A finding that was checked by hand and is certainly made up goes into `is_known` in the script, by commit and file.

**Emergency bypass** (discouraged): `git commit --no-verify`.

> Why this exists: a security audit found the AES wallet-encryption master key and the Supabase service-role key sitting in `web/.env.local` (gitignored, never committed). This hook is the second line of defense against a stray `git add .`.
