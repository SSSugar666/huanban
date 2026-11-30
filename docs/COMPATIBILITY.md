# Compatibility and acceptance

## 0.6 standalone Windows package

Target: Windows x64, official Microsoft Store Codex with its registered execution alias enabled. Package discovery and protocol checks run on the user's own machine; no developer username, personal cloud plugin, system Node or existing development checkout is required.

Measured package 26.1120.6357.0 / engine 0.171.0-alpha.13.2 passed clean-Home native protocol probing and inspection of its own generated schemas. A single EXE passed a fresh extraction/install/repeat/tamper check with runtimeReused=false and personalPluginRequired=false. A separate original-app anonymous probe had no personal account plugin, loaded the local-gated menu API and enforced local disable/re-enable.

Two real credential sources also completed original → saved → original in one isolated native backend, with principal verification and successful quota reads at each step. Both entries remained in the test store. The user's running GUI was not switched and no model tasks were sent. This does not validate the GUI's own complete account lifecycle, inference after switching or long-lived refresh.

The uninstall worker passed against an isolated disposable component tree while retaining the opaque account data file. It was not used to uninstall the user's active app. A second physical clean Windows machine, future package versions, macOS/Linux and non-Store distributions have not been verified. The package remains a preview.

## 0.5 runtime route

On 2026-11-30, the installed Store package 26.1120.6357.0 was activated through its registered chatgpt-desktop.exe alias using ordinary-user helpers. Multiple isolated anonymous windows verified the actual original executable, native engine forwarding, loopback debugger ownership, app://- default-main-frame menu script, and rejection of disabled account actions. Original EXE and ASAR remained unchanged and the EXE signature remained valid.

The packaged runtime also passed a cold-launch probe without installing or copying the original app. Synthetic A→B→A on the same original engine through the new transport passed without exposing correlated private replies. Full logged-in avatar mounting, real account A→B→A, refresh after expiry, voice, multiple windows and Store updates remain unverified. This is a preview, not a broad support claim.

## Historical structural/copy acceptance

Preview scope: Windows x64; Microsoft Store Codex; Node 22.22 or newer.

Measured on 2026-11-30:

- Store package: `26.1120.6357.0`.
- Internal application: `26.1120.50957`.
- Engine: `0.171.0-alpha.13.2`.
- Source ASAR SHA-256:
  `c524092e7df40f372081771fe2afe1b2fdf4920c6df014c5432b4517a5330ba0`.
- Native connection and refresh response contract each match exactly once.
- The browser fixture checks closed/open avatar menus, an empty account list,
  inline switching status and selection changes. Added controls remain inside
  the fixture's native menu; this is not verification of the live native DOM.
- The isolated native integration test accepts synthetic external auth, reads
  back its identity and confirms no auth.json is persisted. Backend addresses are
  loopback and no inference request is made.

Passing unit tests and structural discovery are not evidence of successful real
account switching. Record each layer separately:

| Layer | Required evidence |
| --- | --- |
| Source | Original source hash unchanged; generated JS parses; native unpacked flags preserved |
| Startup | App copy opens; main IPC bridge and injected menu report ready |
| Menu | Avatar menu contains Add account and keyboard-accessible saved account rows |
| Login | Official browser login completes; native identity matches saved metadata |
| Switch | A → B → A, actual engine identity agrees, current thread resumes correctly |
| Refresh | Expiry/401 path is handled by the selected account's helper |
| Busy | Active turn, pending approval and active voice session cannot be switched away |
| Recovery | Lost response, helper death, app restart, corrupt vault and expired login fail visibly |

Only publish support claims for completed layers. Other builds are provisional
even if structural discovery succeeds. Future native workspace/account interfaces
should replace the unstable external-token integration when they provide full
multi-user lifecycle support.
