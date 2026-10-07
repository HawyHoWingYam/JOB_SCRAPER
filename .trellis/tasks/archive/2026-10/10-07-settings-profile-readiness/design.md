# Design

AIRuntimeSettings retains editable form state separately from server settingsPayload. A bounded reusable status reread updates server payload only; freshness state marks reads checking/current/stale. Probe completion always rereads even for rejected/unknown responses. One owned action and read controller prevent stale/unmount commits. Save acknowledgement supplies authoritative metadata and resets ordinary form/transient test feedback; failure preserves edits and communicates lack of acknowledgement.

Each profile renders saved provider/readiness/latest probe state and a distinct draft state. Company Web Search consumes its own server capability, independent from ordinary readiness. Per-profile draft probe results capture the selected-profile request snapshot; edited requests show stale feedback without auto retest or repeated focus changes. Feedback remains scoped to the relevant profile, with the latest action announced/focused and older results retained quietly.

Use shared API JSON lifecycle:15s reads/save, a probe deadline covering existing two-attempt120s model and180s search budgets plus margin (660s). No automatic retries. Isolated PostgreSQL production settings routes/services use deterministic test-only client construction/probe controls; real metadata, fingerprints, saved configuration and execution readiness gates remain intact.
