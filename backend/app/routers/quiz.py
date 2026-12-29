import sqlite3
from typing import List, Optional
from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel, Field
from app.auth import get_current_user
from app.db import get_db, list_user_quiz_scores, process_study_gamification, save_quiz_result
from app.services.quiz_generator import generate_quiz

router = APIRouter(prefix="/api/quiz")


class Card(BaseModel):
    question: str
    answer: str


class QuizRequest(BaseModel):
    cards: List[Card] = Field(min_length=1, max_length=20)


class WrongQuestionItem(BaseModel):
    question: str
    selected_answer: str = ""
    correct_answer: str = ""


class QuizScoreCreate(BaseModel):
    deck_id: Optional[int] = None
    total_questions: int = Field(ge=1)
    correct_answers: int = Field(ge=0)
    wrong_answers: int = Field(ge=0)
    score_percent: float = Field(ge=0, le=100)
    wrong_questions: List[WrongQuestionItem] = Field(default_factory=list)


@router.post("/generate")
def create_quiz(request: QuizRequest):
    try:
        return {"questions": generate_quiz([c.model_dump() for c in request.cards])}
    except Exception as error:
        print("Quiz error:", error)
        raise HTTPException(502, "Quiz generation failed. Please retry.")


@router.post("/scores")
def create_quiz_score(
    payload: QuizScoreCreate,
    x_local_date: Optional[str] = Header(default=None, alias="X-Local-Date"),
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    if payload.correct_answers + payload.wrong_answers != payload.total_questions:
        raise HTTPException(
            422,
            "correct_answers + wrong_answers must equal total_questions.",
        )

    try:
        saved = save_quiz_result(
            conn=conn,
            user_id=current_user["id"],
            deck_id=payload.deck_id,
            total_questions=payload.total_questions,
            correct_answers=payload.correct_answers,
            wrong_answers=payload.wrong_answers,
            score_percent=payload.score_percent,
            wrong_questions=[item.model_dump() for item in payload.wrong_questions],
        )
    except ValueError as error:
        raise HTTPException(404, str(error))

    attempt_id = saved.get("attempt_id") or saved.get("id") or "latest"
    saved["gamification"] = process_study_gamification(
        conn,
        current_user["id"],
        "quiz",
        f"quiz:{attempt_id}",
        40,
        ["complete_quiz"],
        local_date=x_local_date,
    )
    return saved


@router.get("/scores")
def get_quiz_scores(
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    return {"scores": list_user_quiz_scores(conn, current_user["id"])}
