#!/usr/bin/env bash
# Execute only the groups selected by plan.mjs for a preview-scoped pull request.
# Each group's npm script remains the canonical test selector.
set -u

if [ "$#" -ne 2 ]; then
  echo "usage: $0 <preview-groups-csv> <output-dir>" >&2
  exit 2
fi
if [ "${GITHUB_ACTIONS:-}" != true ]; then
  echo "scoped-ci.sh runs only in GitHub Actions" >&2
  exit 2
fi
# The trace profile belongs to the patterns-webkit full lane only (parallel-lane.sh). Scoped groups keep
# the full CLI trace; with the profile set, webkit would also get the profile's only-on-failure PNG.
if [ -n "${PREVIEW_TRACE_PROFILE+x}" ]; then
  echo "PREVIEW_TRACE_PROFILE is not used by scoped groups; inherited value rejected" >&2
  exit 2
fi

CSV=$1
OUT=$2
case "$CSV" in
  Components | Components,Patterns | Components,Patterns,SSR | Components,Patterns,Pages | Components,Patterns,Pages,SSR | \
  Components,Pages | Components,Pages,SSR | Components,SSR | \
  Patterns | Patterns,Pages | Patterns,Pages,SSR | Patterns,SSR | \
  Pages | Pages,SSR | SSR)
    ;;
  *)
    echo "invalid or empty preview_groups: $CSV" >&2
    exit 2
    ;;
esac

mkdir -p "$OUT" || exit 2
export PREVIEW_TEST_PORT=5489
code=0
IFS=, read -r -a groups <<< "$CSV"
for label in "${groups[@]}"; do
  case "$label" in
    Components) group=components ;;
    Patterns) group=patterns ;;
    Pages) group=pages ;;
    SSR) group=ssr ;;
    *) echo "unknown preview group: $label" >&2; exit 2 ;;
  esac
  printf 'SCOPED %s start %s\n' "$label" "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  npm run "test:$group" -- --workers=3 "--output=$OUT/$group" --trace=retain-on-failure
  result=$?
  printf 'SCOPED %s end exit=%s %s\n' "$label" "$result" "$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
  if [ "$result" -ne 0 ] && [ "$code" -eq 0 ]; then code=$result; fi
done
exit "$code"
