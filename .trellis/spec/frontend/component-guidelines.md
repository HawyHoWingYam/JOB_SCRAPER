# Component Guidelines

> How components are built in this project.

---

## Overview

<!--
Document your project's component conventions here.

Questions to answer:
- What component patterns do you use?
- How are props defined?
- How do you handle composition?
- What accessibility standards apply?
-->

(To be filled by the team)

## Dashboard Skill Bucket Contract

The `/api/stats/skills` response includes a `dashboard_bucket` field. The
backend may return taxonomy categories that are not present in the frontend's
preferred display order. Consumers must preserve the preferred order for known
buckets, register non-empty buckets dynamically, and append them after the
known buckets. Treating `dashboard_bucket` as a closed frontend enum can crash
rendering when taxonomy categories evolve.

```js
if (!grouped.has(bucket)) {
  grouped.set(bucket, []);
}
grouped.get(bucket).push(skill);
```

Regression tests should include a response such as
`dashboard_bucket: "Product & Delivery"` and assert both successful rendering
and appended bucket order.

---

## Component Structure

<!-- Standard structure of a component file -->

(To be filled by the team)

---

## Props Conventions

<!-- How props should be defined and typed -->

(To be filled by the team)

---

## Styling Patterns

<!-- How styles are applied (CSS modules, styled-components, Tailwind, etc.) -->

(To be filled by the team)

---

## Accessibility

<!-- A11y requirements and patterns -->

(To be filled by the team)

## Interactive tag controls

Reusable tag components may render a tag as an action only when an action
callback is supplied. Actionable tags must be native `button type="button"`
elements so they receive focus and Enter/Space activation; their visible label
is their accessible name. Display-only tags remain non-interactive elements and
must not acquire a tab stop or button role.

```jsx
{onSkillClick ? (
  <button type="button" className="skill-tag" onClick={() => onSkillClick(skill)}>
    {skill}
  </button>
) : (
  <span className="skill-tag">{skill}</span>
)}
```

Do not attach `onClick` to a display element and rely on a pointer cursor or a
custom keyboard handler. This creates a control that mouse users can activate
but keyboard users cannot reach through the normal tab sequence.

`SkillTags` action buttons (`.skill-tag-button`) and disclosure buttons
(`.skill-tag-more`) have a minimum 44px width/height and use `--text-sm`
(`0.875rem`) with weight 700. Inherit the font family separately; a broad
`font: inherit` reset overwrites the explicit size/weight. Bound tag widths to
their container, allow control text to wrap, and retain the inherited Job
Detail `overflow-wrap: anywhere` for long governed names.

Disclosure retains the original names/order and five-tag initial limit. Enter
expands and Space collapses the same focused button; `aria-expanded` follows
the local state. Neither action starts a read or changes the Browser's applied
scope, route, session storage, draft, or modal return focus.

Native browser coverage is in `e2e/skillDisclosureWorkflow.spec.js`: check
1366/760/320px at 100%/200% root text, visible focus, 44px targets, font tokens,
unbroken and multilingual names, no overflow, and the complete inspect/return
flow. The optional `SKILL_DISCLOSURE_READ_API` corpus tests require a persisted
Job with more than five governed skills, allow only GET and pure search/facet
POST reads, and compare its detail payload before/after. They control the
unrelated Similar Jobs response and do not verify recommendation providers or
whole-database equality. The native callback test uses a Vite HTML entry in
`e2e/fixtures/skillTagsHarness.html` so React's development preamble is loaded.

---

## Common Mistakes

<!-- Component-related mistakes your team has made -->

(To be filled by the team)

## Laptop usability

Use English interface copy and the existing dark tokens. Keep Sidebar groups
Data, Collection, and Processing expanded; Dashboard remains the default and
Settings stays in the footer. Grouping must not add an extra navigation click.
Preserve explicit configuration controls rather than introducing a general
Advanced Options gate. Check 1366×768 and 1440×900 with actual content, not only
loading placeholders. Use the shared `formatControlDateTime` for run timestamps
with timezone context. Display labels may change while persisted status codes,
API payloads, and route identities remain stable.

## Collection loading and empty states

Companies list failures render as alerts and must not also display the successful
empty-query message. A Search click with the same query on page one reloads the
list, allowing recovery after a transient failure; a changed query resets to page
one through the existing state effect. Preserve server-side pagination and do
not trigger Company enrichment while retrying list reads.
