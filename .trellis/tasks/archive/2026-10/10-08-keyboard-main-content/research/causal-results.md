# Causal regression excerpts

Before implementation App tests failed3/5, and exact old App substitution later
failed all3 new browser tests. Current App bytes restored exactly in finally.
Intentional red had trace off and is not passing verification.

```text
   × offers main content before repeated navigation and continues into the actual form 110ms
   × retains a dirty Manual draft and its exit guard while skipping within the view 175ms
   × targets the stable current main after navigation without changing the accepted route 25ms
 Test Files  1 failed (1)
      Tests  3 failed | 2 passed (5)
    Locator: getByRole('link', { name: 'Skip to main content', exact: true })
    Expected: focused
    Error: element(s) not found
    Locator: getByRole('link', { name: 'Skip to main content', exact: true })
    Expected: focused
    Error: element(s) not found
    Locator: getByRole('link', { name: 'Skip to main content' })
    Expected: focused
    Error: element(s) not found
  3 failed
```
