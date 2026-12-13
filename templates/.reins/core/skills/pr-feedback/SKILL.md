---
name: pr-feedback
description: Work through the review comments of the current branch's pull request — the reins AI review's findings and teammates' threads alike. Lists what is pending, fixes it, or closes a thread with the person's reason (false positive, intended, later in a ticket). Use it when the person mentions the PR's comments or review ("let's fix the PR comments", "the one in permissions.js", "that's a false positive", "leave it for DEV-1234", or the same in their language).
---
# PR feedback

The person talks; you run everything. Never ask them to run a command, except a one-time `gh auth login` if `gh` is not logged in. You read GitHub through `gh` with the person's own login; reins only reads the files you give it.

## 1. One list of what is pending

1. The PR of this branch: `gh pr view --json number,url,headRefOid`. None → say so and stop.
2. Unresolved threads, from reins and from teammates:
   ```sh
   gh api graphql -F owner='{owner}' -F name='{repo}' -F pr=<number> -f query='
     query($owner: String!, $name: String!, $pr: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $pr) {
       reviewThreads(first: 100) { nodes { id isResolved isOutdated path line
         comments(first: 20) { nodes { author { login } body url } } } } } } }'
   ```
   Keep the ones with `isResolved: false`. A thread whose first comment holds `<!-- reins:finding <id> -->` is a reins finding; the others are teammates'.
3. The reins summary comment, as structured findings (why, fix, suggestion, plausible or confirmed):
   ```sh
   mkdir -p .reins/tmp
   gh pr view <number> --json comments --jq '[.comments[] | select((.author.login | test("^github-actions")) and (.body | startswith("<!-- reins:review ")))][0].body // empty' > .reins/tmp/pr-review.md
   if [ -s .reins/tmp/pr-review.md ]; then npx reins review --findings .reins/tmp/pr-review.md; else echo "No reins review on this PR yet."; fi
   ```
   It also lists findings without a thread (no line in the diff, or a severity that is not posted inline). Only the workflow's comment counts: anyone can paste a marker in theirs. No reins review yet → list only the threads.
4. Show one short numbered list, most severe first: who (reins or the teammate's login), file:line, one line of what it asks. Do not paste whole comments.

"This comment" with several pending → show the list and ask which; the person can also name the file, the severity or paste the link.

## 2. Fixing

- Fix in the code like any task (triage, notes, level). Do not commit or push unless the repo's rules let you; the person pushes.
- A reins finding with a suggestion: use it when it is right, otherwise fix it your way.
- reins threads close themselves: the next review (after the push) checks the finding again and resolves its thread when fixed. Do not resolve them by hand.
- A teammate's thread stays for its author to resolve: offer a reply saying what changed (show the text, post it when the person agrees):
  `gh api graphql -F thread=<thread id> -F body='<text>' -f query='mutation($thread: ID!, $body: String!) { addPullRequestReviewThreadReply(input: {pullRequestReviewThreadId: $thread, body: $body}) { comment { url } } }'`

## 3. Closing a thread without fixing

When the person says it is a false positive, intended, or for later:

1. Reply in the thread with their reason in plain words (mutation above); for later, name the ticket if they gave one.
2. Resolve it: `gh api graphql -F thread=<thread id> -f query='mutation($thread: ID!) { resolveReviewThread(input: {threadId: $thread}) { thread { id } } }'`
3. Keep what lasts:
   - **Later:** `npx reins audit add "<path>" "<the finding> — <ticket or reason>"`.
   - **Intended, and the reason will hold** (a decision of the module): add it to the module note (`npx reins notes <path>` names it), so the next review does not raise it again. If a line already records that same decision, edit it instead of adding one; a line about another aspect of the same file stays as it is.
   - **False positive:** nothing more; the reply is the record.

Show the reply before posting it; posting and resolving are visible to the whole team.

## 4. Before pushing

If the repo has `.reins/review/config.yml` and a provider key in the environment, you can run `npx reins review --executor opencode` locally after fixing: it prints what CI would post, so what CI finds later is little. It costs a review; say so before running it.
