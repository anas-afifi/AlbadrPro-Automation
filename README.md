# AlbadrPro

AlbadrPro converts manual JSON or CSV test cases into Playwright TypeScript test files.

## Supported step syntax

- `goto https://example.com`
- `click Sign in`
- `fill Username with alice`
- `fill Username = alice`

Unrecognized steps and expected results are emitted as `TODO` comments for manual review.

## CSV columns

Supported column names include `id`, `title`, `type` (`testcase` or `e2e`), `description`, `steps`, and `expected`. Separate multiple steps or expected results with a newline or `|`.

- Detailed test cases (`type: "testcase"`, default) are generated under `<output>/test-cases/`.
- E2E scenarios (`type: "e2e"` or `id` starting with `E2E-`) are generated under `<output>/e2e/` and separated from detailed test cases in the dashboard.

## Usage

```powershell
npm.cmd install
npm.cmd run build
node dist/cli.js --input sample/manual-tests.json --output generated-tests
node dist/cli.js --input sample/manual-tests.csv --output generated-tests
```

To add a login setup before every generated test, provide the login URL and
credentials:

```powershell
node dist/cli.js --input sample/manual-tests.json --output generated-tests --login-url https://example.com/login --username alice --password secret --login-submit "Sign in"
```

The login setup is fixed to username `anas111` and password `1234` for every
generated test by default. They can be overridden with `--username` and
`--password`.

## Test results dashboard

Start the dashboard and open `http://127.0.0.1:4173`:

```powershell
npm.cmd run dashboard
```

Record the result of each test after it runs. The entry is added to
`results.json` (or replaced if the `id` already exists), and the open dashboard
refreshes itself every 3 seconds:

```powershell
# Detailed test case (default: --type testcase)
npm.cmd run record -- --id maintenance-request-statuses --title "Request statuses page" --type testcase --status passed --steps "Open sidebar|Open maintenance requests|Open request statuses" --message "Page opened"

# End-to-End scenario (--type e2e)
npm.cmd run record -- --id e2e-maintenance-full-flow --title "Full maintenance workflow" --type e2e --status passed --steps "Create status|Create check component|Create maintenance order" --message "E2E flow completed"
```

Update `results.json` with current Playwright or manual test results. The
dashboard displays totals, pass/fail counts, pass rate, statuses, timestamps,
and test steps.


## Clean

Delete all screenshots (`*.png` in the project root) and clear the dashboard
data (`results.json`):

```powershell
npm.cmd run clean
```
