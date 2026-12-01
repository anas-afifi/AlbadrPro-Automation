# AlbadrPro agent instructions

## `clean` command

When the user says `clean`, run `npm.cmd run clean` from the project root. It:

- deletes every screenshot (`*.png`) in the project root, and
- resets `results.json` to `[]` so the dashboard is empty.

Do not touch test case files (`*.md`), source code, or `node_modules`.

## After every test

Record the outcome with `npm.cmd run record -- --id <id> --title <title> --status passed|failed --type testcase|e2e ...`
so the dashboard updates (see README).
- Use `--type testcase` (default) for detailed, single-feature test cases.
- Use `--type e2e` (or prefix `--id` with `e2e-`) for End-to-End scenarios so they appear in the dedicated **E2E Scenarios** section on the dashboard.

