import sqlite3
from typing import Literal, Optional
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel
from app.auth import get_current_user
from app.db import (
    _resolve_local_date,
    delete_user_deck,
    get_db,
    get_user_deck,
    list_user_decks,
    process_study_gamification,
    review_flashcard_sr,
    update_flashcard_rating,
)

router = APIRouter(prefix="/api/decks")


class RatingRequest(BaseModel):
    rating: Optional[Literal["known", "revision"]] = None


class SRReviewRequest(BaseModel):
    quality: Literal["again", "hard", "good", "easy"]


@router.get("")
def list_decks(
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    return {"decks": list_user_decks(conn, current_user["id"])}


@router.get("/{deck_id}")
def get_deck(
    deck_id: int,
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    deck = get_user_deck(conn, current_user["id"], deck_id)
    if not deck:
        raise HTTPException(404, "Flashcard deck not found.")
    return deck


@router.patch("/cards/{card_id}/rating")
def set_card_rating(
    card_id: int,
    payload: RatingRequest,
    x_local_date: Optional[str] = Header(default=None, alias="X-Local-Date"),
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    updated = update_flashcard_rating(conn, current_user["id"], card_id, payload.rating)
    if not updated:
        raise HTTPException(404, "Flashcard not found.")
    if payload.rating in ("known", "revision") and updated.get("changed"):
        today_str = _resolve_local_date(x_local_date).isoformat()
        mission_keys = ["review_cards"]
        if payload.rating == "known":
            mission_keys.append("revise_cards")
        updated["gamification"] = process_study_gamification(
            conn,
            current_user["id"],
            "card_review",
            f"card_review:{card_id}:{today_str}",
            10,
            mission_keys,
            local_date=today_str,
        )
    return updated


@router.post("/cards/{card_id}/review")
def review_card_sr(
    card_id: int,
    payload: SRReviewRequest,
    x_local_date: Optional[str] = Header(default=None, alias="X-Local-Date"),
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    result = review_flashcard_sr(
        conn, current_user["id"], card_id, payload.quality, local_date=x_local_date
    )
    if not result:
        raise HTTPException(404, "Flashcard not found.")
    today_str = _resolve_local_date(x_local_date).isoformat()
    mission_keys = ["review_cards"]
    if payload.quality in ("good", "easy"):
        mission_keys.append("revise_cards")
    result["gamification"] = process_study_gamification(
        conn,
        current_user["id"],
        "card_review",
        f"card_review:{card_id}:{today_str}",
        10,
        mission_keys,
        local_date=today_str,
    )
    return result


@router.delete("/{deck_id}")
def remove_deck(
    deck_id: int,
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    deleted = delete_user_deck(conn, current_user["id"], deck_id)
    if not deleted:
        raise HTTPException(404, "Flashcard deck not found.")
    return {"deleted": True, "deck_id": deck_id}

