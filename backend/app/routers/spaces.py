import sqlite3
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from app.auth import get_current_user
from app.db import (
    create_user_space,
    delete_user_space,
    get_db,
    list_user_spaces,
    update_user_space,
)

router = APIRouter(prefix="/api/spaces")


class SpacePayload(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=240)


@router.get("")
def get_spaces(
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    return {"spaces": list_user_spaces(conn, current_user["id"])}


@router.post("")
def create_space(
    payload: SpacePayload,
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    name = payload.name.strip()
    if not name:
        raise HTTPException(422, "Space name cannot be empty.")
    return create_user_space(conn, current_user["id"], name, payload.description.strip())


@router.patch("/{space_id}")
def update_space(
    space_id: int,
    payload: SpacePayload,
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    name = payload.name.strip()
    if not name:
        raise HTTPException(422, "Space name cannot be empty.")
    updated = update_user_space(
        conn, current_user["id"], space_id, name, payload.description.strip()
    )
    if not updated:
        raise HTTPException(404, "Study space not found.")
    return updated


@router.delete("/{space_id}")
def remove_space(
    space_id: int,
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    deleted = delete_user_space(conn, current_user["id"], space_id)
    if not deleted:
        raise HTTPException(404, "Study space not found.")
    return {"deleted": True, "space_id": space_id}
