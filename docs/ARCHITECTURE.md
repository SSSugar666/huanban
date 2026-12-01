# Architecture

## 0.6 standalone installer

Current-user integration.json is the feature gate. No cloud plugin, marketplace entry, personal plugin ID, development checkout or system Node installation is needed at runtime. The installer registers a normal Windows Installed Apps removal entry.

The registered original-app alias and native stdio bridge are retained. Before normal restart, a clean temporary Home checks native external-token switching and the installed generated protocol schema. This is a protocol compatibility check, not a service-acceptance or every-platform guarantee.

NativeAccountSource keeps a stable profile reference for the original login. Its credential store stays owned by the original native app; transient access tokens are requested through a native helper on demand and are not copied into the vault. Added OAuth accounts keep the existing CurrentUser DPAPI protection. AccountController resolves either source before using the same idle/verification transaction.

The older cloud-plugin gate remains for historical 0.5 plans only. New 0.6 plans select local gating explicitly. The original client's identity notifications continue to reset its own conversation caches.

## Runtime transport (introduced in 0.5)

```mermaid
flowchart LR
    L[Current-user launch entry] --> A[Registered original app alias]
    A --> G[Signed original GUI]
    G --> S[CLI stdio adapter]
    S --> E[Signed original engine]
    E --> O[Original model service]
    S --> C[Account controller and DPAPI vault]
    C --> U[Avatar menu binding]
    U --> G
```

The launch entry discovers the current signed Store package and activates its registered alias. It does not write or copy the original client. Only that process tree receives CODEX_CLI_PATH; the adapter starts the original engine and preserves ordinary protocol messages. Private request IDs and owned refresh requests are consumed by the controller. New turns and normal account mutations wait for an in-flight switch.

The GUI opens a random loopback-only debug listener. Attachment verifies the exact PID, executable and creation time, then the app://- main frame and its default execution context. A nonce-named binding provides only fixed menu operations. Every new target attachment rechecks listener identity. Credentials are absent from the project's renderer API and diagnostic logs; the original application's own interfaces and logs are separate.

The loopback debugger is a material local attack surface. It is not authenticated isolation from other local users or malware; it is never bound to an external interface and no permissive origin flag is added. A native alias helper restricts inherited handles to NUL so the original GUI cannot retain installer result pipes. Original program hashes and vendor signatures stay intact.

Current 0.6 sessions use the local feature gate described above. Only historical 0.5 plans use the plugin inventory gate and original-home metadata helper. Current-identity refresh can finish after the feature is disabled. On a failed attachment no last-account restore is dispatched.

## Historical copy / in-place architecture (0.1–0.4)

```mermaid
flowchart LR
    A[Avatar menu] -->|fixed IPC actions| B[Main controller]
    B --> C[DPAPI vault]
    B -->|native protocol| D[Existing app-server connection]
    B -->|isolated official login| E[Temporary native app-server]
    D --> F[OpenAI service]
    E --> F
```

The menu receives display metadata only. It cannot choose arbitrary RPC methods,
file paths, login URLs, tokens or proxy destinations. IPC accepts the trusted
`app://-` top frame only. The main process derives all operations from a fixed
allowlist. No listening HTTP or remote debugging port is added.

The renderer mounts controls only inside the existing avatar dropdown. It adds no
floating launcher, separate account window or full-screen switching overlay.
First sign-in uses the native app flow. Adding an account saves an independent
login without changing the current account; switching always requires selection.

## Native attachment

The installer discovers a semantic `workspaceSwitching` service construction and
captures that existing local connection. It does not depend on minified variable
names or hashed filenames. It discovers the adjacent native response correlation
contract for host-owned token refresh. Ambiguous/missing anchors stop installation.

The copy adds four small integration points: early main bootstrap, restricted
preload bridge, existing connection attachment, and the previously unhandled
external-token refresh branch. JavaScript is parsed before packaging. Sandboxed
preload permissions remain unchanged. The Windows ASAR integrity resource is
updated to match the copied archive; no integrity fuse is disabled. This changes
the copied executable's vendor signature; the original executable is unchanged.

## Switch transaction

1. Acquire a controller mutation lock and a cross-process vault lock.
2. Resolve the explicitly selected saved account; refresh through its isolated
   native helper only when needed. Refresh material never enters the renderer.
3. Pause new turn/start/resume/fork admissions on the attached local connection.
4. Enumerate loaded native threads. Manual selection interrupts active turns and
   confirms that they stopped; automatic startup restore leaves active tasks alone.
   Unsubscribe old threads, then confirm the loaded set is empty.
5. Durably mark the switch outcome uncertain before dispatching external login.
6. Request native external login and read back the actual engine token identity.
7. Commit the selected account only after user and workspace identity match.
8. Release pending admissions and refresh the menu.

If login's response is lost, inspect identity once; never retry login or blindly
roll back. Unknown results leave switching disabled until explicit reconciliation.
All original conversation files stay on disk; no synthetic continuation is sent.

## Credential lifecycle

Each new account uses a new official browser sign-in in an isolated temporary
Home. This avoids importing refresh tokens that may still be rotating in another
Codex instance. Successful account records are DPAPI-encrypted before publication.
Temporary native auth files exist during browser login and refresh under a
current-user/SYSTEM-only parent ACL. Normal completion removes the helper Home;
an operating-system crash can leave it behind. No raw request/error bodies are
written to this project's logs.

Native external-auth refresh requests are handled in the app-server host. A
cross-process lock serializes them with menu operations; `previousAccountId` is
checked before renewing. The native helper remains the refresh implementation;
this project does not implement token-exchange network requests itself.

## Scope

This is a small account menu, not an account pool, billing router, proxy, automatic
rotation tool or subscription-sharing service. Compatibility and server policies
remain external dependencies; a client-side identity check does not establish
server authorization or make a private interface stable.
