import io
import re
from typing import Any, Dict, List, Tuple
import pdfplumber

HEADER_KEYWORDS = {
    "booking", "guest", "name", "status", "arrival", "departure",
    "check", "checkin", "checkout", "source", "channel", "portal",
    "room", "nights", "rate", "revenue", "other", "bills", "bill",
    "invoice", "folio", "total", "amount", "remaining", "balance",
    "paid", "pending", "due", "phone", "mobile", "contact", "email",
    "date", "category", "description", "expense", "particulars",
    "voucher", "ref", "reference", "id", "sleepers", "guests",
    "pax", "cancellation", "payment", "mode", "method", "remarks",
}

TOTAL_ROW_PREFIXES = (
    "total", "grand total", "sub total", "subtotal",
    "page total", "overall total", "summary",
)


def _clean_cell(value: Any) -> str:
    if value is None:
        return ""
    return re.sub(r"\s+", " ", str(value)).strip()


def _header_keyword_score(cells: List[str]) -> int:
    score = 0
    for cell in cells:
        tokens = set(re.findall(r"[a-z]+", cell.lower()))
        if tokens & HEADER_KEYWORDS:
            score += 1
    return score


def _is_total_or_banner_row(cells: List[str]) -> bool:
    non_empty = [c for c in cells if c]
    if not non_empty:
        return True
    first_low = non_empty[0].lower().rstrip(":").strip()
    if any(first_low == p or first_low.startswith(f"{p} ") for p in TOTAL_ROW_PREFIXES):
        return True
    if len(non_empty) == 1 and re.match(r"^(page \d+|report details|generated|printed)", first_low):
        return True
    return False


def _normalize_table_matrix(raw_table: List[List[Any]]) -> Tuple[List[str], List[List[str]], int]:
    """
    Given a raw matrix of cells from pdfplumber, locate the true header row,
    strip completely empty columns, and return (headers, data_rows, score).
    """
    cleaned = [[_clean_cell(c) for c in row] for row in (raw_table or [])]
    cleaned = [row for row in cleaned if any(row)]
    if len(cleaned) < 2:
        return [], [], 0

    col_count = max(len(r) for r in cleaned)
    padded = [r + [""] * (col_count - len(r)) for r in cleaned]

    # Drop columns that are completely blank across every row
    keep_cols = [
        idx for idx in range(col_count)
        if any(row[idx] for row in padded)
    ]
    if len(keep_cols) < 2:
        return [], [], 0
    padded = [[row[idx] for idx in keep_cols] for row in padded]

    # Search first few rows for the real column header row
    best_hdr_idx = 0
    best_hdr_score = -1
    for idx in range(min(4, len(padded) - 1)):
        row = padded[idx]
        non_empty_cnt = sum(1 for c in row if c)
        kw_score = _header_keyword_score(row)
        combined = kw_score * 10 + non_empty_cnt
        if kw_score >= 2 and combined > best_hdr_score:
            best_hdr_score = combined
            best_hdr_idx = idx

    if best_hdr_score < 0:
        return [], [], 0

    raw_headers = padded[best_hdr_idx]
    headers = []
    seen_headers: Dict[str, int] = {}
    for idx, h in enumerate(raw_headers):
        base = h or f"Column {idx + 1}"
        if base in seen_headers:
            seen_headers[base] += 1
            headers.append(f"{base} ({seen_headers[base]})")
        else:
            seen_headers[base] = 1
            headers.append(base)

    data_rows = []
    for row in padded[best_hdr_idx + 1:]:
        if _is_total_or_banner_row(row):
            continue
        # Skip repeated header rows
        if [_clean_cell(c).lower() for c in row] == [h.lower() for h in raw_headers]:
            continue
        data_rows.append(row)

    if not data_rows:
        return [], [], 0

    table_score = _header_keyword_score(headers) * 100 + len(headers) * 10 + len(data_rows)
    return headers, data_rows, table_score


def _extract_borderless_by_coordinates(page: Any) -> Tuple[List[str], List[List[str]], int]:
    """
    Fallback extractor when a PDF table has no vector border lines:
    clusters words by Y coordinate into visual rows, locates header column X-bands,
    and maps each row's words into the nearest header column band.
    """
    words = page.extract_words(keep_blank_chars=False, x_tolerance=3, y_tolerance=3) or []
    if not words:
        return [], [], 0

    # Group words into visual lines (within ~4pt Y difference)
    words.sort(key=lambda w: (round(w["top"], 1), w["x0"]))
    lines: List[List[dict]] = []
    for w in words:
        if not lines or abs(w["top"] - lines[-1][0]["top"]) > 4.5:
            lines.append([w])
        else:
            lines[-1].append(w)

    for line in lines:
        line.sort(key=lambda w: w["x0"])

    # Locate the line most likely to be the table header
    best_idx = -1
    best_score = 0
    for idx, line in enumerate(lines[:-1]):
        # Split line into cell chunks separated by >= 10pt horizontal gaps
        chunks: List[Tuple[float, float, str]] = []
        for w in line:
            if not chunks or (w["x0"] - chunks[-1][1]) > 10.0:
                chunks.append((w["x0"], w["x1"], w["text"]))
            else:
                prev_x0, _, prev_txt = chunks[-1]
                chunks[-1] = (prev_x0, w["x1"], f"{prev_txt} {w['text']}")
        kw = _header_keyword_score([c[2] for c in chunks])
        if kw >= 3 and len(chunks) >= 3:
            sc = kw * 20 + len(chunks)
            if sc > best_score:
                best_score = sc
                best_idx = idx

    if best_idx < 0:
        return [], [], 0

    # Build X-column intervals from header chunks
    hdr_chunks: List[Tuple[float, float, str]] = []
    for w in lines[best_idx]:
        if not hdr_chunks or (w["x0"] - hdr_chunks[-1][1]) > 10.0:
            hdr_chunks.append((w["x0"], w["x1"], w["text"]))
        else:
            prev_x0, _, prev_txt = hdr_chunks[-1]
            hdr_chunks[-1] = (prev_x0, w["x1"], f"{prev_txt} {w['text']}")

    headers = [c[2] for c in hdr_chunks]
    boundaries: List[Tuple[float, float]] = []
    for i, (x0, x1, _) in enumerate(hdr_chunks):
        left = 0.0 if i == 0 else (hdr_chunks[i - 1][1] + x0) / 2.0
        right = float("inf") if i == len(hdr_chunks) - 1 else (x1 + hdr_chunks[i + 1][0]) / 2.0
        boundaries.append((left, right))

    data_rows: List[List[str]] = []
    for line in lines[best_idx + 1:]:
        row_cells = [""] * len(headers)
        for w in line:
            cx = (w["x0"] + w["x1"]) / 2.0
            assigned = 0
            for col_idx, (left, right) in enumerate(boundaries):
                if left <= cx < right:
                    assigned = col_idx
                    break
            row_cells[assigned] = f"{row_cells[assigned]} {w['text']}".strip() if row_cells[assigned] else w["text"]
        if not _is_total_or_banner_row(row_cells):
            data_rows.append(row_cells)

    if not data_rows:
        return [], [], 0

    score = _header_keyword_score(headers) * 100 + len(headers) * 10 + len(data_rows)
    return headers, data_rows, score


def extract_pdf_table(file_bytes: bytes) -> Dict[str, Any]:
    """
    Extract structured tabular headers and rows from an uploaded PDF report.
    Supports bordered grid tables (e.g., OYO / OTA / invoice / expense reports)
    as well as multi-page tables and borderless aligned PDF tables.
    """
    if not file_bytes or not file_bytes.lstrip()[:5].startswith(b"%PDF"):
        raise ValueError("The uploaded file is not a valid PDF document.")

    with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
        if not pdf.pages:
            return {"headers": [], "rows": [], "rowCount": 0}

        primary_headers: List[str] = []
        primary_score = -1
        merged_rows: List[List[str]] = []

        for page_idx, page in enumerate(pdf.pages):
            candidates = []

            # Strategy 1: Bordered vector tables (lines/rects) — highest accuracy
            for raw_tbl in page.extract_tables() or []:
                h, r, sc = _normalize_table_matrix(raw_tbl)
                if h and r:
                    candidates.append((h, r, sc))

            # Strategy 2: Text-aligned table fallback if no bordered table matched cleanly
            if not candidates:
                text_tables = page.extract_tables({
                    "vertical_strategy": "text",
                    "horizontal_strategy": "text",
                    "snap_tolerance": 4,
                    "join_tolerance": 4,
                }) or []
                for raw_tbl in text_tables:
                    h, r, sc = _normalize_table_matrix(raw_tbl)
                    if h and r:
                        candidates.append((h, r, sc))

            # Strategy 3: Coordinate X-band clustering fallback
            if not candidates:
                h, r, sc = _extract_borderless_by_coordinates(page)
                if h and r:
                    candidates.append((h, r, sc))

            if not candidates:
                # If subsequent page continues an already discovered table without repeating header
                if page_idx > 0 and primary_headers:
                    for raw_tbl in page.extract_tables() or []:
                        cleaned = [[_clean_cell(c) for c in row] for row in raw_tbl if any(_clean_cell(c) for c in row)]
                        for row in cleaned:
                            if len(row) == len(primary_headers) and not _is_total_or_banner_row(row):
                                if [c.lower() for c in row] != [h.lower() for h in primary_headers]:
                                    merged_rows.append(row)
                continue

            # Pick the highest-scoring table on this page (ignoring small top KPI summary boxes)
            candidates.sort(key=lambda item: item[2], reverse=True)
            best_h, best_r, best_sc = candidates[0]

            if not primary_headers:
                primary_headers = best_h
                primary_score = best_sc
                merged_rows.extend(best_r)
            elif len(best_h) == len(primary_headers):
                # Multi-page continuation with repeated header row
                for row in best_r:
                    if [c.lower() for c in row] != [h.lower() for h in primary_headers]:
                        merged_rows.append(row)
            elif best_sc > primary_score and len(best_h) > len(primary_headers):
                # Edge case where page 1 only had a small summary box and page 2 had main table
                primary_headers = best_h
                primary_score = best_sc
                merged_rows = list(best_r)

        if not primary_headers or not merged_rows:
            return {"headers": [], "rows": [], "rowCount": 0}

        row_dicts = []
        for row in merged_rows:
            row_obj = {}
            for idx, header in enumerate(primary_headers):
                row_obj[header] = row[idx] if idx < len(row) else ""
            if any(v for v in row_obj.values()):
                row_dicts.append(row_obj)

        return {
            "headers": primary_headers,
            "rows": row_dicts,
            "rowCount": len(row_dicts),
        }
