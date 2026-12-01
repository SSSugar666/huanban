# Contributing

Keep changes focused on manual local account switching. Add meaningful tests for
credential lifecycle, identity verification, concurrency and compatibility changes.
Do not add account sharing, silent switching, request routing or credential export.

1. Install Node 22.22+ and run `npm ci --ignore-scripts`.
2. Run `npm test`. Windows runs DPAPI tests; optional native-engine tests use
   invalid synthetic credentials only.
3. For an adapter change, preserve semantic discovery and exact match counts;
   test missing and ambiguous contracts. Never enable a patch just by weakening
   the matcher.
4. Record source version/hash and the actual verification layers completed in
   `docs/COMPATIBILITY.md`. Do not turn a static pass into an end-to-end claim.
5. Run `git diff --check` and review every staged file before publishing.

Windows CI runs unit tests, the packaged installer checks and release-file
validation. It does not install the official desktop app or validate real-account
switching. Platform support and publication rules are defined in
`release/platforms.json` and `docs/RELEASING.md`.

Never commit `.build`, `node_modules`, official binaries/archives, actual accounts,
real conversations, local logs, screenshots with private information or credential
backups. Source releases must remain independently rebuildable and contain only
this project's code and notices.
