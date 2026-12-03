# Changelog

## 0.6.0-preview.23

- Automatically connect the Windows avatar account menu when opening Huanban, after installation and when enabling the feature. Reopening an existing status window requests the same connection flow.
- Route the Open ChatGPT button through a serialized connection check. Restore a healthy original window; recover an unconnected window through a normal restart without requiring a manual exit.
- Confirm that the account-menu API can reach the native backend before displaying Connected. Show a retryable result when connection fails or the original refuses to close.
- Add native status-window and launcher checks for automatic connection, failure feedback and retry.

## 0.6.0-preview.22

- Recheck the original GUI identity when restoring its listener or window fails. A process that exited or whose PID was reused no longer blocks a subsequent launch with a stale managed-session error.
- Preserve live or unreadable original sessions, including explicit shutdown refusals, instead of starting a competing client.
- Add regression checks for exit races, PID reuse and protected live sessions.

## 0.6.0-preview.21

- Add an experimental macOS Apple Silicon application and DMG with per-user installation, login startup, status controls and removal that retains encrypted accounts.
- Bind the Mac CLI adapter through signed Electron utility helpers to the exact original GUI PID and creation time. Keep original app files and transport settings intact.
- Protect Mac credentials with Keychain and AES-GCM; verify loopback listeners and serialize launches.
- Keep feature state consistent across atomic file replacements without flickering on identical settings.
- Publish Windows and Mac packages only from one successful CI source, with combined manifests and SHA256 verification. Intel original-client integration remains unavailable for the ARM64-only official package validated here.

## 0.6.0-preview.20

- Redesign the installation and status page with a clear enabled badge, separate background/startup/version fields, and a prominent Open ChatGPT action.
- Clear transient avatar-menu feedback when the menu closes. Cancelled sign-in callbacks no longer leave a cancellation message behind.
- Add the first macOS platform core: application discovery, official browser login dispatch and a Keychain-backed encrypted vault. Apple Silicon and Intel core checks pass in CI; a complete macOS desktop installer is not yet available.
- Organize download links, supported platforms and documentation in the project README.

## 0.6.0-preview.19

- Let manual account selection interrupt running old-account turns instead of requiring natural task completion. Confirm interruption, release old subscriptions, and verify the new identity before marking selection. Automatic restore never interrupts tasks.
- Track native turn notifications to avoid fetching message history during normal interruption; use the native thread read when tracking is unavailable. Stale busy flags without a running turn no longer block manual selection.
- Open an existing managed window directly from the status page. Keep cold-start compatibility probes out of the existing-window restore path.
- Add isolated tests for interruption failures, delayed completion, stale flags and native turn lifecycle. Keep task data and original app files intact.

## 0.6.0-preview.18

- Make the 换班 desktop shortcut open an installed status page directly. Previously it only activated the original app, so clicking while that app was already open produced no obvious feedback.
- Reuse the installer's status UI in a small installed control executable. Repeated opening restores the existing status window; the explicit Open ChatGPT action retains the original launch flow.
- Keep installation/repair in the installer. The desktop status page refreshes state without extracting components or opening the original app automatically.

## 0.6.0-preview.17

- Replace the code-window placeholder with an illustrated pair of shift-worker mascots: one alert, one sleepy, with a small coding mark.
- Redesign the installation/status page with larger typography, a quiet status panel, flat rounded buttons, the matching mascot and a draggable minimal title area. Retain keyboard focus cues and separate close/disable actions.
- Embed the artwork in the installer. Keep the existing installation, background and account-switching behavior.

## 0.6.0-preview.15

- Give 换班 a custom monochrome icon: overlapping code windows with a terminal mark, supplied as editable SVG and multi-resolution Windows ICO.
- Embed the icon in the installer and companion launchers, use it in the status window, and set an explicit shortcut icon. Rename the owned desktop entry to 换班 and migrate only this tool's old shortcut.
- Remove either owned shortcut name during uninstall; retain unrelated desktop entries. Keep internal component paths stable for upgrades.

## 0.6.0-preview.14

- Add Stop and exit to the installation/status window: disable account controls, remove only this tool's owned login startup entry, and wait for the companion to exit cooperatively. Preserve the original window and encrypted accounts.
- Show Enable when disabled; restore the setting, startup registration and companion without reinstalling or automatically reopening the original app.
- Label closing the state page separately as Close window. Already loaded native protocol adapters remain until the original app exits normally; stopping the watcher is not a claim that all in-process integration has unloaded.
- Check disable/re-enable settings, owned startup commands and both button states in isolated installer checks. No production stop is performed by the self-tests.

## 0.6.0-preview.13

- Show a persistent installed-state page on repeat invocation of the same installer: component version, enabled flag, observed companion process and registered login startup entry. Do not silently reinstall or open the original app.
- Keep initial progress and completion visible; provide explicit Open ChatGPT, Repair installation and Close actions. Installation no longer automatically invokes the app launcher.
- Update the common installation receipt for interactive and install-only deployment. Read current registration/files/settings/processes for the state page instead of trusting a stale receipt.
- Use the product name 换班 in the installer and Installed Apps. Internal component paths and existing shortcuts remain compatible.
- Extend the installer feedback checks to cover already-installed, stopped and disabled states. A running companion is not proof of a mounted avatar menu.

## 0.6.0-preview.12

- Reuse an already correct private-directory ACL instead of repeatedly propagating permissions over populated runtime profiles. A measured local preparation step that exceeded ten seconds now completes in about 0.3 seconds.
- Use bounded native process/ACL preparation actions in packaged builds, with UTF-8 paths, exact original-package paths and reparse checks. Keep the 30-second automatic-start limit.
- Wait for captured native background components by PID and creation time, plus a short quiet period, before a coordinated relaunch. Do not terminate remaining components or touch unrelated applications.
- Retain private original-GUI stderr and per-stage startup timing so early JavaScript failures can be diagnosed. No native protocol stdout is copied to diagnostics.
- Compare managed-window birth timestamps at WMI's microsecond precision when restoring existing sessions.
- These changes coordinate this companion's launches; they do not patch the original application's JavaScript or guarantee that its own quick-relaunch issue is fixed.

## 0.6.0-preview.11

- Return a distinct launcher-busy exit code and retain a bounded retry opportunity for a freshly opened original. Do not permanently consume its attachment attempt when another launch owns the mutex.
- Keep only one dispatch per PID/birth in flight. Genuine completed failures are not retried by unmanaged-window foreground events; older windows and PID reuse retain the existing protections.
- Wait briefly for a restored renderer to become visible instead of treating its first hidden animation frame as a permanent startup failure. Persistently hidden windows still fail readiness.
- Release private native RPC pipes after shutdown, including output handles retained by descendants, so finished account helpers do not keep their host process alive.

## 0.6.0-preview.10

- Seed the renderer with a public account snapshot before mounting its menu; push complete state updates without an extra list round trip.
- Reconnect immediately after a renderer context closes, retry startup attachment every 100 ms for 15 seconds, and remove duplicate listener verification within one scan. Original-window startup may still require normal attachment/restart; this is not a native preinstalled menu.
- Verify the loopback listener through Windows IP Helper in packaged builds, retaining exact PID/executable/birth checks without PowerShell's TCP inventory startup cost.
- Reconcile account DOM in place, retain pointer/focus targets and saved-account order, and show switching progress within the existing add row rather than resizing the menu.
- When startup restoration finds the selected identity already logged in, verify it and retain the native session rather than logging in again and refreshing subscriptions unnecessarily.
- Use a small local CurrentUser DPAPI helper in packaged builds instead of starting PowerShell for every encrypted-vault read/write. Keep identical entropy/format and validate cross-reading with existing encrypted data; source-only runs retain the previous implementation.
- Preserve running-task checks, native identity confirmation and encrypted commits before reporting a successful switch. This reduces local overhead; native authentication and conversation refresh still take time.

## 0.6.0-preview.8

- Restrict avatar-menu ownership to an app-server launched directly by the official desktop process. Tool helpers that inherit the CLI override remain transparent and cannot replace the desktop bridge.
- Invalidate readiness and pending requests on engine exit, even when console descendants retain stdio handles; prevent a late UI attach after shutdown.
- Refresh an open stationary menu every 15 seconds, cache successful quota reads for one minute, and retry failed reads after 15 seconds.
- Distinguish loading, unavailable and an account that does not provide a five-hour window in quota hover text, with a last-update timestamp. No quota is inferred or invented.
- Darken account names, email and quota labels, increase quota-number weight, and retain readable text when an action is disabled. Clear recovered-connection text only after the current account is confirmed.
- Bound anonymous-probe normal shutdown to its exact GUI identity and private profile, preserving all other original windows.

## 0.6.0-preview.7

- Keep the installer completion window visible until Finish is clicked instead of closing it after 1.5 seconds.
- Distinguish installed components from a successful client launch, and write versioned installation/launch results so a launch failure is not misreported as a failed installation.
- Add an isolated completion-window check covering visible feedback, enabled Finish, and closing by user action without touching the original app.

## 0.6.0-preview.6

- Require a visible, restored native window and a responsive visible renderer before reporting startup success. Explicitly show the original GUI from the hidden helper; isolate Electron as well as Chromium in anonymous probes.
- Preserve an identified managed session on verification failure instead of launching a competing GUI. Distinguish Windows foreground denial from missing, hidden or unresponsive windows, and wait for default-profile GUI children to exit before replacement.
- Observe ordinary per-user show/foreground window events in addition to cold-start polling. Only a verified, fresh redundant root can receive normal shutdown; existing tasks and arbitrary process names are not a shutdown scope.
- Keep `--install-only` free of background process launches, preventing callers that wait for the install process tree from waiting indefinitely on its companion.
- Verify native anonymous-window cold start, three minimize/restore cycles, three hide/restore cycles, close-state detection and user-level window events. A physical reboot and actual signed-in original-icon relaunch still need separate field verification.

## 0.6.0-preview.4

- Add a per-user sign-in companion so newly opened original Codex windows can attach without remembering another shortcut. A normal restart may be needed to load the per-process bridge; this is not zero-restart injection.
- Bind automatic restart to the exact PID/birth, current Windows session, signed original path and 30-second startup window. Preserve running managed versions, private-profile probes, older windows and changed targets; attempt each process only once.
- Focus an existing managed window by its verified native identity, including a hidden tray window, instead of invoking system app activation that could show another unmanaged instance.
- Register/update the companion during installation and remove its owned Run value on uninstall. No Windows service, elevation, original-binary edits or model proxy is added.

## 0.6.0-preview.3

- Align quota circles across current and inactive accounts by reserving the same remove-action gutter on every row.
- Keep names and emails within their own column at narrow native-menu widths, with equal row spacing and no horizontal overflow. Move plan information to the account tooltip to leave room for names.
- Verify row geometry at 230px and 280px menu widths, including a long name, a three-digit quota, and changing the selected account.

## 0.6.0-preview.2

- Match an email-only current-account fallback to its unique saved/native-reference row, preventing a third synthetic account and the incorrect unsaved-account prompt. Ambiguous workspaces retain their distinct rows without guessing their identity.
- Remove the account checkmark. Highlight only the selected account name in green; email, plan, quota rings and background retain their ordinary styling.
- Add regressions for metadata fallback, repeated-current-account rendering, same-email workspace ambiguity and the name-only selection appearance.

## 0.6.0-preview.1

- Make the Windows installer self-contained: a local feature setting replaces the dependency on a personally created cloud plugin. No ZIP upload, AI-assisted second installation or separately installed Node is needed.
- Check the installed native protocol in an isolated Home before requesting a normal original-app restart, and recheck after a package/engine change.
- Preserve the original native account as a stable public reference. Obtain its current token on demand through a native helper; do not copy its credential store into the account vault. An official added login can replace this reference.
- Add a Windows Installed Apps uninstall entry with normal-close handling, bounded component paths and retained encrypted account data.
- Retain the existing compact avatar menu and two quota rings. Instantaneous switching and zero UI refresh are still not guaranteed.

## 0.5.0-preview.5

- Treat native cache deletion/recreation as a reason to refresh authoritative plugin inventory, rather than as uninstall. Explicit plugin config changes still invalidate immediately; account actions always verify installation state.
- Cache credential-free public account snapshots against the encrypted store's file identity and modification stamp. Reopening the menu does not require repeated DPAPI decryption.
- Preload inventory and public snapshots before UI attachment, and serve confirmed presentation state while metadata refreshes in the background.
- Queue a follow-up menu read when a newer state arrives during an in-flight request so an outdated disabled result cannot leave the controls missing.

## 0.5.0-preview.4

- Fingerprint the account plugin's actual config and manifest contents instead of treating every cache rewrite or unrelated config save as disablement. Preserve fail-closed handling for real state changes.
- Keep quota reads off the switch path and preserve per-account cached snapshots when selecting the next identity. Reuse transaction authorization only while the verified plugin state remains valid.
- Use the original menu font and color with avatar/name on the left and two small quota rings on the right. Reset times appear on hover. Remove card backgrounds, bars, loading paragraphs and the redundant local-account heading.
- Avoid a duplicate current-account checkmark while native identity metadata is loading.
- Continue forwarding real native account-change notifications: the original client resets conversation caches on these events. This release does not promise zero UI refresh or instantaneous switching.
- Reuse identical, hash-verified bundled Node bytes across version directories to avoid another large runtime copy during an update.

## 0.5.0-preview.2

- Wait for asynchronous idle-thread unload before switching, with bounded waiting and active-task refusal.
- Group the current account and saved accounts in the avatar menu, showing separate five-hour/weekly remaining usage and reset times from native metadata reads. Inactive-account reads run in isolated helpers and do not change the current login.
- Unsaved native accounts are identified as current and need an official login before they can be selected again; no original credentials are imported.

- Open official OAuth authorization URLs with Windows ShellExecute and await its result. Starting Explorer alone no longer counts as opening the login page.
- Keep failed browser dispatches retryable in the existing avatar menu without creating another login session or exposing authorization URLs to the renderer.
- Upgrade this project's desktop shortcut to the new runtime directory while preserving unrelated shortcuts; reuse only the matching runtime revision.
- Real logged-in avatar mounting is now observed. Real two-account switching and token renewal remain unverified.

## 0.5.0-preview.1 — installer revision 1

- Validate extracted files before committing the installation directory and retry transient Windows access/sharing errors for a bounded period. Do not change permissions or elevate.
- Serialize concurrent installers and write complete setup failures to a diagnostic file instead of truncating the path in the window.
- Exercise real extraction, directory commit, repeated installation, modified-file rejection and bounded retry behavior during package checks. Installation-only validation does not restart the original app.

## 0.5.0-preview.1

- Replace protected-file installation with an ordinary-user runtime bridge using the original registered Windows execution alias.
- Preserve the original executable, ASAR, package identity, native data paths and model network destinations.
- Add a native CLI stdio adapter with private RPC correlation, host-owned refresh handling and turn admission during switches.
- Attach the existing avatar-only UI through a random loopback debugger port after validating the exact original process, start time and main frame.
- Restrict GUI process handle inheritance so the launcher can exit without owning the GUI's result pipes.
- Package a per-user installer and an entry that opens the installed original app; existing same-name plugin records remain usable as the feature switch.
- Real isolated original-app launch, UI-script attachment and disabled-action denial have been verified. Real logged-in avatar mounting, two-account end-to-end switching and long-lived refresh remain pending.

## Unreleased

- Actual in-place installation on this machine's Store package 26.1120.6357.0 failed with Win32 error 5; original hashes and signature remain unchanged. The feature is not available on this installation.
- Probe archive write access before any app shutdown, record failure phase and Windows error code, and provide an explicit incompatibility message.
- Add a non-writing elevated `--probe` diagnostic; successful privilege activation did not grant the archive write handle on this machine.

## 0.4.0-preview.1

- Start first-time integration directly from the installer without an extra install confirmation.
- Connect the installer to guarded startup verification and ordinary-user package reactivation.
- Request normal shutdown through Windows Restart Manager, restricted to the exact original main GUI processes; never force shutdown. Cancelled authorization and failed preflight leave the running app open.
- Restore and reopen original files after a failed startup where normal shutdown succeeds.
- Hide avatar controls immediately on plugin-state invalidation, ignore stale UI responses, and observe atomic configuration replacements.
- Recheck plugin state before login dispatch, including when disabled during credential renewal.
- Package the switch plugin and first-time installer separately. ZIP upload does not automatically execute native installation code.
- Real Store-package startup, native avatar mounting, real-account A → B → A and renewal remain pending acceptance.

## 0.3.0-preview.1

- Bind avatar controls and new account actions to native installed/enabled plugin state.
- Observe native plugin mutations, cache changes and configuration changes; verify state again on interaction.
- Use a separate native metadata connection on the original home, avoiding the selected external account's in-memory auth.
- Add a one-time guarded loader installer with startup verification and attempted restore on failure.
- Provide a small switch plugin without the installer wrapper. The loader stays installed when the plugin is removed.
- Actual original-app startup, live uninstall behavior and two-account acceptance remain pending.

## 0.2.0-preview.1

- Uploadable local plugin package wrapping the reversible in-place patch installer.
- Embedded runtime for the original app, preserving its native home and environment.
- Fixed-path privileged worker with durable backups, hash checks, rollback and explicit restore.
- Separate renderer-ready and avatar-controls-mounted diagnostics.
- Original Store package write/startup and real multi-account acceptance are pending.
- Plugin removal does not restore application files automatically; restore first.

## 0.1.0-preview.1

- Windows private app-copy installer with semantic compatibility detection.
- Avatar menu integration for official browser login and manual account selection.
- All added controls stay inside the existing avatar dropdown; adding an account
  saves it without changing the current identity.
- CurrentUser DPAPI vault and isolated native login/refresh helpers.
- Busy-thread checks, idle connection clearing, identity verification and uncertain
  outcome reconciliation.
- Synthetic protocol, failure-path and Windows encryption tests.

Preview: real multi-account acceptance remains pending. No supported-version claim
is implied by structural discovery alone.
