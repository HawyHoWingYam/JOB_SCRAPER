# Execution

1. Add failing AddJobPage remount-after-lost-response regression using actual form.
2. Implement scoped recovery owner and explicit replay/request lifecycle; cover
   success, rejection, duplicate approval, storage failures, deadline/body failure,
   changed fields, endpoint isolation and stale/duplicate callbacks.
3. Add readonly isolated smoke inspection and real browser post-commit response
   loss for create, edit and approved duplicate; poll real current embedding and
   verify detail, search and export after recovery.
4. Run frontend/backend quality gates and independent Standards/Spec reviews.
5. Capture the recovery contract in specs, refresh the local UI, clean owned test
   resources, commit/archive task and record verified session evidence.
