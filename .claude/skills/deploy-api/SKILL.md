---
name: deploy-api
description: "Deploy Tokio's online API (../tokio-api) to production. Runs its tests, shows what would change, applies new migrations, deploys its main branch, then checks that production answers and goes back if it doesn't. Only the user runs it."
disable-model-invocation: true
---

# Deploy the API

Production (`https://api.tokio.ialfaro.com`) changes for every Tokio and the website as soon as it's deployed. Running this skill is the user's yes, for that deploy only. Never deploy it another way, even when asked in words: tell the user to run `/deploy-api` (the user's call).

Every command runs in `../tokio-api`, whose `AGENTS.md` has its rules.

## Steps

1. Check the branch: `main`, clean and level with `origin/main` (`git fetch origin`, then `git status --short --branch`). If anything is off, stop and tell the user: only what's merged gets deployed.
2. Run `yarn test`, `yarn typecheck` and `yarn format:check`. The repo has no CI, so nothing else checks it. Stop if one fails.
3. Find what's live, with the command under Commands. The message starts with the commit it was deployed from; without one, take `main`'s last commit before its date. Keep the version ID: it's the way back.
4. Tell the user what would change, in a few plain sentences: `git diff <commit>..HEAD -- src migrations wrangler.jsonc`. If that's empty, there's nothing to deploy: say so and stop.
5. Ask again only about what going back wouldn't undo, or what has to be there first:
   - A new file in `migrations/`: once the user agrees, `npx wrangler d1 migrations apply tokio-api --env production --remote`, before deploying.
   - A secret the code now needs and `npx wrangler secret list --env production` doesn't name: the user sets it, as `SETUP.private.md` says.
6. Run the checks under Commands, to know what was already failing.
7. Deploy: `yarn deploy --message "<short sha> <subject>"`, for the commit at `HEAD`.
8. Run the checks again. If one that passed now fails, go back with `npx wrangler rollback <version id> --env production --message "<why>" --yes`, then tell the user.

## Commands

What's live, without the account's email that the full answer holds:

```sh
WRANGLER_HIDE_BANNER=true npx wrangler deployments list --env production --json | node -e '
const last = JSON.parse(require("fs").readFileSync(0, "utf8")).at(-1);
console.log(last.created_on, last.versions[0].version_id, last.annotations["workers/message"]);'
```

The checks. None of them opens an issue or changes anything:

```sh
API=https://api.tokio.ialfaro.com/v1
report() {
  curl -s -w " %{http_code}\n" -H "Origin: $1" -H "content-type: application/json" \
    --data '{"kind":"feature","title":"check","text":"check","token":"none"}' "$API/reports"
}
report https://tokio.ialfaro.com # {"error":"check_failed"} 403: Turnstile answers
report https://example.com       # {"error":"forbidden"} 403: only the website may send
curl -s -o /dev/null -w "%{http_code}\n" "$API/roblox/places" # 200: Roblox answers
# 204: the database answers. Unlinks a made-up token, which nobody has
curl -s -o /dev/null -w "%{http_code}\n" -X DELETE -H "Authorization: Bearer $(printf 'a%.0s' {1..43})" "$API/roblox/pair"
```

## Done when

The checks pass on the new version, and the user knows what went live and its version ID.
