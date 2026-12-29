import io
import zipfile

import pymupdf
from docx import Document
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE

MAX_UNZIPPED = 100 * 1024 * 1024  # guard against zip bombs
SUPPORTED = (".pdf", ".pptx", ".docx", ".txt")


def extract_pdf(data: bytes) -> dict:
    # Open the PDF directly from memory
    try:
        doc = pymupdf.open(stream=data, filetype="pdf")
    except Exception:
        raise ValueError("This file is not a readable PDF.")

    with doc:
        if doc.needs_pass:
            raise ValueError("Password-protected PDFs are not supported.")
        pages = [page.get_text() for page in doc]

    text = "\n".join(pages).strip()
    if not text:
        raise ValueError("No selectable text found. It may be a scanned PDF.")

    return {"pages": len(pages), "text": text}


def _check_zip(data: bytes):
    # .pptx and .docx are zip files; check size before unpacking
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            if sum(item.file_size for item in archive.infolist()) > MAX_UNZIPPED:
                raise ValueError("File is too large once unpacked.")
    except zipfile.BadZipFile:
        raise ValueError("This is not a valid Office file. Old .ppt/.doc are not supported.")


def _row_text(row) -> str:
    # Join table cells; return "" for a row with no text
    cells = [cell.text.strip() for cell in row.cells]
    return " | ".join(cells) if any(cells) else ""


def _shape_text(shape) -> list:
    parts = []
    if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
        for child in shape.shapes:
            parts.extend(_shape_text(child))
    if shape.has_text_frame:
        parts.append(shape.text_frame.text)
    if getattr(shape, "has_table", False) and shape.has_table:
        for row in shape.table.rows:
            parts.append(_row_text(row))
    return parts


def extract_pptx(data: bytes) -> dict:
    _check_zip(data)
    try:
        deck = Presentation(io.BytesIO(data))
    except Exception:
        raise ValueError("This file is not a readable PowerPoint (.pptx).")

    slides = []
    for number, slide in enumerate(deck.slides, start=1):
        parts = []
        for shape in slide.shapes:
            parts.extend(_shape_text(shape))
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            parts.append("Notes: " + slide.notes_slide.notes_text_frame.text)
        body = "\n".join(p for p in parts if p.strip())
        if body:
            slides.append(f"[Slide {number}]\n{body}")

    text = "\n\n".join(slides).strip()
    if not text:
        raise ValueError("No text found in the slides. They may contain only images.")
    return {"pages": len(deck.slides), "text": text}


def extract_docx(data: bytes) -> dict:
    _check_zip(data)
    try:
        doc = Document(io.BytesIO(data))
    except Exception:
        raise ValueError("This file is not a readable Word document (.docx).")

    parts = [paragraph.text for paragraph in doc.paragraphs]
    for table in doc.tables:
        for row in table.rows:
            parts.append(_row_text(row))

    text = "\n".join(p for p in parts if p.strip()).strip()
    if not text:
        raise ValueError("No text found in this document.")
    return {"pages": 0, "text": text}  # Word files have no fixed page count


def extract_txt(data: bytes) -> dict:
    if b"\x00" in data[:4096]:
        raise ValueError("This does not look like a plain text file.")
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1252", errors="replace")
    text = text.strip()
    if not text:
        raise ValueError("The text file is empty.")
    return {"pages": 0, "text": text}


def extract_document(data: bytes, filename: str) -> dict:
    name = (filename or "").lower()
    if name.endswith(".pdf"):
        return extract_pdf(data)
    if name.endswith(".pptx"):
        return extract_pptx(data)
    if name.endswith(".docx"):
        return extract_docx(data)
    if name.endswith(".txt"):
        return extract_txt(data)
    raise ValueError("Unsupported file type. Upload a PDF, PPTX, DOCX or TXT file.")