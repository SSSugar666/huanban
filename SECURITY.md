# Security and privacy

0.6 is an unofficial Windows runtime integration using an unstable native external-token interface. It cannot guarantee freedom from service-side restrictions or protect against malware running as the same Windows user.

- The original signed GUI, engine, WindowsApps files, ACLs, signature policy and Electron fuses are unchanged. No client copy is created. The original native model destinations are preserved; there is no model-request reverse proxy or automatic account rotation.
- A registered application alias starts the original with a per-process CLI adapter and random 127.0.0.1 debug port. Validate listener PID, path, creation time and the app://- main frame before attachment. This is an extra local attack surface, not a cross-user security boundary.
- New 0.6 sessions use a local current-user setting. No personal cloud plugin is required. Disabled or malformed settings refuse account actions. Historical 0.5 plugin plans retain their legacy gate only for compatibility.
- Preview 4 adds an HKCU Run entry for a per-user companion. It watches newly opened official GUI processes, never opens Codex merely because Windows signed in, and attempts each observed process only once. Automatic normal shutdown is restricted to the exact PID/birth, current session and 30-second startup window; older windows and explicit private profiles are preserved. A signature/package compatibility check precedes shutdown. Disabling the Windows startup entry stops automatic attachment. Uninstall removes only the owned Run value and waits for the companion to exit before component removal.
- Saved OAuth credentials use CurrentUser DPAPI. Public menu snapshots cache only display fields; a file identity/modification stamp invalidates them. Menu APIs never expose arbitrary RPC, tokens, files or native credential stores.
- The original login is retained as a profile reference. Native helpers obtain and refresh its transient access token in memory through the original Home and native credential backend; its auth file/keychain is not copied into the account vault. A changed original source is rejected rather than silently replacing the referenced identity.
- Temporary login/refresh helpers may require native plaintext auth files in private directories. Their paths are bounded, and logs use fixed status codes. Native application logs are outside this project's logging guarantee.
- Active or unknown tasks refuse switching. Idle unload is awaited for a bounded period. Lost login responses are reconciled without replay. Compatibility probes use synthetic invalid tokens, a private Home and an unreachable test provider base; they do not prove real service acceptance.
- Real account-change notifications still reach the original client and can reset its conversation caches. No claim of zero UI refresh or instantaneous switching is made.

## Removal

Windows Installed Apps invokes the installed launcher in uninstall mode. It requests normal shutdown using Restart Manager and stops if refused. A separate current-user worker waits for the launcher and runtime processes to exit, validates the exact component root and reparse boundaries, then removes this project's component files, owned shortcut and uninstall registration. It does not delete unrelated applications or the original package. Encrypted account data and local diagnostics remain in the user data directory by default. Removal is not a service-side token revocation.

The cleanup worker has been tested against an isolated disposable installation tree. Tests do not uninstall the user's active original app. A clean-Home protocol test is not a second physical Windows-machine test. Real two-account end-to-end model use, expiry refresh, multi-window behavior and different supported package revisions remain to be validated.

Do not post vaults, auth files, tokens, cookies, private browser profiles, raw protocol payloads or private runtime sessions in public issues.
