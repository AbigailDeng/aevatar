#!/usr/bin/env bash

set -u -o pipefail

TARGET_REPO_ROOT="${TARGET_REPO_ROOT:-$(pwd)}"
OUTPUT_DIR="${OUTPUT_DIR:-${TARGET_REPO_ROOT}/docs/audit-scorecard}"
REPORT_DATE="${REPORT_DATE:-$(date -u +%Y-%m-%d)}"
REPORT_PATH="${REPORT_PATH:-${OUTPUT_DIR}/${REPORT_DATE}-refactor-team-monitoring.md}"

mkdir -p "${OUTPUT_DIR}"
cd "${TARGET_REPO_ROOT}" || exit 1

commit_sha="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
branch_name="$(git branch --show-current 2>/dev/null || true)"
if [[ -z "${branch_name}" ]]; then
  branch_name="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo detached)"
fi

run_started_at="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
overall_status="PASS"
guard_rows=""
failure_details=""

append_failure_detail() {
  local title="$1"
  local output="$2"

  failure_details+=$'\n'
  failure_details+="### ${title}"$'\n\n'
  failure_details+='```text'$'\n'
  failure_details+="$(printf '%s\n' "${output}" | sed -n '1,80p')"$'\n'
  failure_details+='```'$'\n'
}

run_guard() {
  local name="$1"
  local script_path="$2"

  if [[ ! -f "${script_path}" ]]; then
    guard_rows+="| ${name} | SKIP | file not found |"$'\n'
    return
  fi

  local output
  set +e
  output="$(bash "${script_path}" 2>&1)"
  local status=$?
  set -e

  if [[ ${status} -eq 0 ]]; then
    guard_rows+="| ${name} | PASS | - |"$'\n'
    return
  fi

  overall_status="FAIL"
  guard_rows+="| ${name} | FAIL | exit ${status} |"$'\n'
  append_failure_detail "${name}" "${output}"
}

count_hits() {
  local pattern="$1"
  shift

  local output
  set +e
  output="$(rg -n "${pattern}" "$@" 2>/dev/null)"
  local status=$?
  set -e

  if [[ ${status} -eq 0 ]]; then
    printf '%s\n' "${output}" | sed '/^[[:space:]]*$/d' | wc -l | tr -d ' '
    return
  fi

  echo 0
}

count_rg_files() {
  local pattern="$1"
  shift

  local output
  set +e
  output="$(rg -l "${pattern}" "$@" 2>/dev/null)"
  local status=$?
  set -e

  if [[ ${status} -eq 0 ]]; then
    printf '%s\n' "${output}" | sed '/^[[:space:]]*$/d' | wc -l | tr -d ' '
    return
  fi

  echo 0
}

status_cell() {
  local count="$1"
  if [[ "${count}" == "0" ]]; then
    echo "Clean"
  else
    echo "Found"
  fi
}

getawaiter_count="$(count_hits 'GetAwaiter\(\)\.GetResult\(\)' src)"
typeurl_contains_count="$(count_hits 'TypeUrl\.Contains\(' src test)"
workflow_ai_dependency_count="$(count_hits 'Aevatar\.AI\.Core' src/workflow/Aevatar.Workflow.Core 2>/dev/null)"
midlayer_dictionary_count="$(count_hits '(Dictionary<|ConcurrentDictionary<|HashSet<|Queue<)' src/Aevatar.CQRS.Projection.Core src/Aevatar.CQRS.Projection.Runtime src/workflow 2>/dev/null)"
lock_count="$(count_hits '(lock[[:space:]]*\(|Monitor\.|SemaphoreSlim)' src agents)"
json_fact_storage_count="$(count_hits '(JsonSerializer|Newtonsoft\.Json|System\.Text\.Json)' src agents -g '*.cs')"
eventstore_query_count="$(count_hits 'IEventStore' src -g '*Query*.cs' -g '*Read*.cs' -g '*ReadModel*.cs')"
taskrun_actor_state_count="$(count_hits 'Task\.Run\(' src agents -g '*.cs')"
inmemory_prod_count="$(count_rg_files 'InMemory' src agents -g '!**/*.Tests/**' -g '!**/*Tests.cs')"

run_guard "architecture_guards.sh" "tools/ci/architecture_guards.sh"
run_guard "query_projection_priming_guard.sh" "tools/ci/query_projection_priming_guard.sh"
run_guard "projection_state_version_guard.sh" "tools/ci/projection_state_version_guard.sh"
run_guard "projection_state_mirror_current_state_guard.sh" "tools/ci/projection_state_mirror_current_state_guard.sh"
run_guard "projection_route_mapping_guard.sh" "tools/ci/projection_route_mapping_guard.sh"
run_guard "workflow_binding_boundary_guard.sh" "tools/ci/workflow_binding_boundary_guard.sh"
run_guard "test_stability_guards.sh" "tools/ci/test_stability_guards.sh"

cat > "${REPORT_PATH}" <<EOF
# Refactor Team Monitoring Report - ${REPORT_DATE}

## Run

- Status: ${overall_status}
- Started at: ${run_started_at}
- Repository root: ${TARGET_REPO_ROOT}
- Branch: ${branch_name}
- HEAD: ${commit_sha}
- Mode: monitoring-only

This report is intentionally read-only. It does not create branches, commit files, push changes, open pull requests, or run automatic fixes.

## Static Scan Summary

| Category | Status | Count |
|----------|--------|-------|
| GetAwaiter().GetResult() | $(status_cell "${getawaiter_count}") | ${getawaiter_count} |
| TypeUrl.Contains() | $(status_cell "${typeurl_contains_count}") | ${typeurl_contains_count} |
| Workflow.Core -> AI.Core dependency | $(status_cell "${workflow_ai_dependency_count}") | ${workflow_ai_dependency_count} |
| Mid-layer collection candidates | $(status_cell "${midlayer_dictionary_count}") | ${midlayer_dictionary_count} |
| lock / Monitor / SemaphoreSlim candidates | $(status_cell "${lock_count}") | ${lock_count} |
| JSON usage candidates in production paths | $(status_cell "${json_fact_storage_count}") | ${json_fact_storage_count} |
| IEventStore in query/read candidates | $(status_cell "${eventstore_query_count}") | ${eventstore_query_count} |
| Task.Run candidates | $(status_cell "${taskrun_actor_state_count}") | ${taskrun_actor_state_count} |
| InMemory references in production paths | $(status_cell "${inmemory_prod_count}") | ${inmemory_prod_count} |

The static scan is advisory. Guard script failures below are the blocking monitoring signal.

## Guard Results

| Guard | Status | Details |
|-------|--------|---------|
${guard_rows}

## Failure Details
${failure_details:-No guard failures.}

## Next Action

- PASS: no action required for this monitoring cycle.
- FAIL: inspect the failing guard output and decide whether to open a focused fix PR.
EOF

if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  cat "${REPORT_PATH}" >> "${GITHUB_STEP_SUMMARY}"
fi

echo "Monitoring report written to ${REPORT_PATH}"

if [[ "${overall_status}" != "PASS" ]]; then
  exit 1
fi
