from app.request_monitoring import CORS_EXPOSED_HEADERS, REQUEST_ID_HEADER


def test_browser_can_read_export_and_request_diagnostic_headers():
    assert CORS_EXPOSED_HEADERS == ("X-Export-Row-Count", REQUEST_ID_HEADER)
