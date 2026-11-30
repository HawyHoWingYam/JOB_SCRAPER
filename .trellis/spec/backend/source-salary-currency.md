# Source salary currency evidence

## 1. Scope / Trigger

Apply to collected salary labels, current Source creation/update/detail repair,
public salary fields/CSV, and structured HKD salary windows. No schema, exchange
rate, pay-period normalization or historical backfill is part of this contract.

## 2. Signatures

`parse_salary_range(label: str | None) -> (int | None, int | None, str | None)`
supports complete integer/decimal/dollar/K amount tokens and supplies explicit currency.
`salary_currency_evidence(label) -> frozenset[str | None]` owns recognition.
`SUPPORTED_SALARY_CURRENCIES` contains the nine existing product codes;
`SUPPORTED_MANUAL_SALARY_CURRENCIES` remains the compatible public schema alias.

## 3. Contracts

- Recognize supported explicit codes and HK$/US$ aliases, case-insensitively.
  Bare dollar signs, missing/negotiable and unrecognized evidence do not mean HKD.
  Unknown dollar prefixes contribute a None marker, so a known plus unknown
  currency cannot silently become one comparable range. Mixed known codes also
  return no comparable numeric bounds/currency. Preserve original text and units.
- Explicit CTGoodJobs structured currency keeps precedence over label inference,
  with whitespace trimmed and uppercase normalized. Other parser consumers include
  actual ingest, direct OfferToday data, JobsDB detail repair and compatibility
  mapping helpers. Do not restore the old blanket HKD default in any consumer.
- Source `JobRepository._create_source_job` supplies `sqlalchemy.null()` when
  currency is absent/None, including omitted data. SQLAlchemy's client-side Column
  default otherwise treats None as omitted and inserts HKD. Explicit SQL NULL
  preserves unknown evidence without changing model/schema. Updates already
  assign None; retain ordinary Source skip/transaction/vector ownership.
- Manual creation keeps its explicit schema default HKD and its same nine-code
  validation/normalization. No source inference changes operator-authored values.
- If either salary_min/max is present, shared structured filtering requires stored
  salary_currency=HKD. Legacy GET already documents HKD; POST fields document the
  same unit. Search/facets/CSV and ranked candidates share this predicate. If both
  bounds are absent, do not constrain currency; preserve foreign/unknown records.
- Keep existing inclusive numeric overlap, open/NULL endpoint behavior, zero,
  layer intersection, applied scope, result order and ranking bounds. There is no
  currency conversion or promise of monthly/annual/hourly comparability. Raw units
  remain readable rather than silently converted or added.
- Nullable detail/card currency stays null; CSV uses an empty currency cell.
  Genuine raw salary text takes precedence in existing UI formatting. Do not
  substitute HKD, zero or an invented period for unknown Source evidence.
- No automatic repair of historically misclassified rows, receipt bypass or
  mutation of shared data. Replaying an already-settled ingest event preserves its
  original settlement; a separate explicit rebuild decision is needed for old
  persisted errors. Recognized formats are bounded, not a universal salary parser.

## 4. Validation & Error Matrix

| Input / condition | Required result |
| --- | --- |
| HK$30,000–HK$40,000 | HKD numeric range, matching HKD windows |
| US$30,000–US$40,000 | USD numeric range; unfiltered visible, excluded from HKD windows |
| USD $30K–$40K per year | USD30000–40000, raw annual unit preserved |
| $30,000–$40,000 | Numeric evidence with unknown currency; no HKD match |
| No/negotiable salary | NULL bounds/currency; no fabricated HKD |
| HK$ range mixed with US$/C$/NZD dollar evidence | No comparable structured range; exact raw label retained |
| New Source with missing currency | Actual PostgreSQL NULL despite legacy default |
| CT structured currency " usd " | USD, honoring explicit evidence |
| Source salary repair rolls back | Original label/bounds/currency restored |
| Manual omits currency | Existing explicit HKD default retained |

## 5. Good / Base / Bad Cases

Good: a USD posting remains browseable/exportable in its native currency, while
an HKD amount filter excludes it without conversion. Base: missing currency is
unknown, not an invisible HKD assumption. Bad: parsing the $ substring in US$ and
then assigning HKD, or allowing an ORM default to undo correct unknown evidence.

## 6. Tests Required

`test_source_salary_currency.py` uses parsed `_test` PostgreSQL before engine open,
unique actual Redis, three Source ingest paths, public detail/search/facets/CSV,
HKD windows, JobsDB repair/rollback, direct OfferToday/compatibility helpers,
explicit CT metadata and actual NULL persistence. Keep Manual product, salary
window validation, Source/Manual search/embedding/ingest and facet regressions.
Do not weaken the database safety inventory; its guarded variable is database_url.

Native task evidence extends the original collected workflow with a USD-bearing
ingest/repair seam, currency/raw-unit CSV assertions, and real lexical/semantic/
hybrid HKD search/export exclusions before clearing Description. Keep original
detail/Source link/ranking/CSV/blank-vector and original-input replay assertions.
Private copied cached MiniLM, owned PG/Redis and dev/build browser variants are
actual; no live provider/currency conversion/model quality claim is made.

## 7. Wrong vs Correct

```python
# Wrong: None is omitted by the client-side ORM default and becomes HKD.
job = Job(salary_currency=None)
# Correct inside the Source creation boundary:
job = Job(salary_currency=null())
```

```python
if filters.salary_min is not None or filters.salary_max is not None:
    query = query.filter(Job.salary_currency == "HKD")
```

## 8. Exact Source amount evidence

### Scope and signatures

`parse_salary_range` owns complete monetary-token acceptance;
`_parse_salary_value(amount, suffix) -> int | None` supplies an exact value in the
existing nonnegative PostgreSQL Integer domain. Parser consumers, raw labels,
currency ownership and public shapes remain as above. No Manual amount schema,
pay-period/FX conversion, new numeric column or historical repair is introduced.

### Required behavior

- Dollar-prefixed plain digits or conventional three-digit comma groups may have
  a decimal fraction and optional K/k. Consume the complete token; unsupported
  suffixes, leftover numeric punctuation and unmatched dollar evidence cannot
  be accepted as a shorter prefix. Bare dollar currency remains unknown.
- Decimal.as_integer_ratio, optional exact numerator multiplication by1000 and
  divmod avoid binary float and Decimal-context rounding. Accept only remainder0
  and0<=value<=2147483647. Fractional whole units, negative or overflow amounts
  retain currency/raw text but have no comparable structured bounds. Do not
  truncate cents, clamp overflow or drop the posting merely for an unknown bound.
- One supported token remains an exact amount. Two supported tokens require an
  explicit hyphen/en-dash/em-dash/to/至 range separator, optionally followed by
  the repeated currency prefix, and min<=max. More than two amounts, bonus-style
  addition or inverted ranges have no comparable bounds. Do not reorder evidence.
- If a single matched amount is followed by an unsupported bare second range
  endpoint, do not claim the first was an exact salary. This is bounded format
  support rather than inference of unspecified currency, K suffix or units.
- Invalid amount ranges retain an independently recognized currency; mixed
  currencies retain the earlier no-currency/no-bounds result. Both numeric bounds
  are absent together when a supported range cannot be represented exactly.
- Three-source ingest and ordinary repair retain the Job, source text and events.
  Current receipt replay, update/skip/rollback/projection behavior and HKD/NULL
  query membership are unchanged. Explicit CT structured facts retain precedence.

### Examples and verification

| Input | Structured amount result |
| --- | --- |
| HK$25.5K–HK$30K per month |25500–30000/HKD; raw monthly label unchanged |
| US$30.5K–US$40.25K |30500–40250/USD; excluded from HKD windows |
| HK$25,500.00 |25500 exact/HKD |
| HK$0.001K |1 exact/HKD |
| HK$25.50 per hour |Unknown bounds/HKD; no rounding/period conversion |
| HK$25.5000000000000000000000000001K |Unknown bounds/HKD; no context rounding |
| HK$2147483647.00 / HK$2147483648 |First representable; second unknown bounds |
| HK$25,50, malformed decimal, unsupported suffix |Unknown bounds; no prefix value |
| HK$30K–HK$20K, bonus addition, three amounts |Unknown bounds; original evidence retained |

`test_source_salary_amounts.py` inventories the parsed *_test guard and checks
exact tokens, three-source actual Redis/PG creation, public detail/search/GET/
facets/CSV, point-window membership, repair/rollback and update/skip ownership.
Keep prior currency, salary-window, Source/Manual/worker/search regressions.
The native task extends the same original collected model workflow with decimal-K
creation and repair, actual numeric/raw-label CSV assertions, and original-input
replay after create/repair/clear on development and built frontends. Label formats
outside this contract and historical stored errors require separate decisions.
