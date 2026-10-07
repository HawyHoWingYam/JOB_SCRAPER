# Design

Extract the existing request loop as a private apiFetch(url, options, bodyType).
Keep apiFetchJson as the same public interface; add apiFetchBlob to consume a
successful response with blob(), while errors still parse the governed JSON
envelope. Both share deadlines, merged cancellation, request IDs, logging and
retry semantics. No automatic retries for the export POST.

Job Browser owns one export AbortController. Starting a result request or
unmounting invalidates that export synchronously. After awaiting the shared
transport, only the retained non-aborted controller may download or update error
and loading state. Deadline is 60000ms including response consumption. Export is
disabled during isLoading and the handler also guards active search/export
controllers, closing the event-to-render interval.

Independent facet requests do not invalidate exports: they cannot commit a new
result scope. Draft edits leave export enabled using activeScope/appliedMode.
Starting a search cancels an earlier export. After a failed search, active scope
and mode are unchanged and become exportable again.
