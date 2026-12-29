import sqlite3
from typing import Annotated, Optional
from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel
from app.auth import get_current_user
from app.db import (
    assign_document_space,
    delete_user_document,
    get_db,
    list_user_documents,
    process_study_gamification,
    save_document_and_deck,
)
from app.services.ai_generator import generate_flashcards
from app.services.extractor import SUPPORTED, extract_document

router = APIRouter(prefix="/api/documents")
MAX_BYTES = 10 * 1024 * 1024  # 10 MB


class DocumentSpaceUpdate(BaseModel):
    space_id: Optional[int] = None


def check_type(filename: str):
    if not filename.lower().endswith(SUPPORTED):
        raise HTTPException(400, "Please upload a PDF, PPTX, DOCX or TXT file.")


@router.get("")
def get_documents(
    space_id: Optional[int] = None,
    unassigned_only: bool = False,
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    return {
        "documents": list_user_documents(
            conn,
            current_user["id"],
            space_id=space_id,
            unassigned_only=unassigned_only,
        )
    }


@router.patch("/{document_id}")
def move_document_space(
    document_id: int,
    payload: DocumentSpaceUpdate,
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    try:
        updated = assign_document_space(
            conn, current_user["id"], document_id, payload.space_id
        )
    except ValueError as error:
        raise HTTPException(404, str(error))
    if not updated:
        raise HTTPException(404, "Document not found.")
    return updated


@router.delete("/{document_id}")
def remove_document(
    document_id: int,
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    deleted = delete_user_document(conn, current_user["id"], document_id)
    if not deleted:
        raise HTTPException(404, "Document not found.")
    return {"deleted": True, "document_id": document_id}


@router.post("/extract")
async def extract(file: UploadFile = File(...)):
    filename = file.filename or ""
    check_type(filename)

    data = await file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "File is larger than 10 MB.")

    try:
        result = extract_document(data, filename)
    except ValueError as error:
        raise HTTPException(422, str(error))

    return {
        "filename": filename,
        "pages": result["pages"],
        "characters": len(result["text"]),
        "preview": result["text"][:1000],
    }


@router.post("/generate")
def generate(
    file: UploadFile = File(...),
    space_id: Annotated[Optional[int], Form()] = None,
    x_local_date: Optional[str] = Header(default=None, alias="X-Local-Date"),
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    filename = file.filename or ""
    check_type(filename)

    data = file.file.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "File is larger than 10 MB.")

    try:
        extracted = extract_document(data, filename)
    except ValueError as error:
        raise HTTPException(422, str(error))

    try:
        cards = generate_flashcards(extracted["text"])
    except Exception as error:
        print("AI error:", error)
        raise HTTPException(502, "Flashcard generation failed. Check the terminal.")

    try:
        saved = save_document_and_deck(
            conn=conn,
            user_id=current_user["id"],
            filename=filename,
            page_count=extracted["pages"],
            character_count=len(extracted["text"]),
            file_size_bytes=len(data),
            cards=cards,
            space_id=space_id,
        )
        doc_id = saved.get("document_id") or saved.get("id") or filename
        saved["gamification"] = process_study_gamification(
            conn,
            current_user["id"],
            "upload",
            f"doc_upload:{doc_id}",
            25,
            ["upload_doc"],
            local_date=x_local_date,
        )
        return saved
    except ValueError as error:
        raise HTTPException(404, str(error))
