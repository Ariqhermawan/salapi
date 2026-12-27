#!/usr/bin/env bash
# Answers 0 only when a pull request's CI already passed on exactly these files, so main need not run them again (main.yml).
# Any other answer, a failed command included, means: run everything.   bash .github/already-tested.sh [commit]
set -euo pipefail
merge=$(git rev-parse --verify "${1:-HEAD}^{commit}")
full() { echo "Run in full: $1"; exit 1; }

parents=$(git show -s --format=%P "$merge")
[[ $parents =~ ^([0-9a-f]+)\ ([0-9a-f]+)$ ]] || full "not the merge of one branch"
main=${BASH_REMATCH[1]} head=${BASH_REMATCH[2]}
# Both: a branch that lacks a commit of main was tested without it, and a merge can be given other files by hand.
git merge-base --is-ancestor "$main" "$head" || full "the branch did not have the latest main"
[ "$(git rev-parse "$merge^{tree}")" = "$(git rev-parse "$head^{tree}")" ] || full "the merge has other files than its branch"
# A pull request reads the npm cache of main but not another one's, so main saves the cache of a new lockfile.
[ "$(git rev-parse "$main:web/package-lock.json")" = "$(git rev-parse "$merge:web/package-lock.json")" ] || full "web/package-lock.json changed"
passed=$(gh run list --workflow ci.yml --event pull_request --commit "$head" --status success --json databaseId --jq '.[0].databaseId // empty')
[[ $passed =~ ^[0-9]+$ ]] || full "no CI run of a pull request passed on $head"
echo "Already tested: run $passed passed on $head, which has the same files"
