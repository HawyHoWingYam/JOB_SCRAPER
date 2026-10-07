# Causal regression excerpts

Original components from045c6df7 were temporarily substituted and current bytes
restored exactly in finally before final checks. Intentional browser red had tracing
disabled; these failures are baseline evidence, not passing checks.

Component output:

```text
 ❯ src/features/taskControl/shared/ConfirmActionDialog.test.jsx (1 test | 1 failed) 96ms
 ❯ src/components/companies/CompanyDetailModal.test.jsx (2 tests | 2 failed) 93ms
      Latest attempt failed
      Latest attempt failed
 Test Files  2 failed (2)
      Tests  3 failed (3)
```

Browser output:

```text
    Expected: true
    Received: false
    > 58 |     expect(await focusRemainsInside(dialog)).toBe(true);
    Expected: true
    Received: false
    > 152 |         expect(await focusRemainsInside(dialog)).toBe(true);
    Expected: true
    Received: false
    > 58 |     expect(await focusRemainsInside(dialog)).toBe(true);
    Expected: true
    Received: false
    > 152 |         expect(await focusRemainsInside(dialog)).toBe(true);
  4 failed
```
