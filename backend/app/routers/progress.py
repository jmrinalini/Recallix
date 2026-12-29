from typing import List, Literal
from fastapi import APIRouter
from pydantic import BaseModel, Field
from app import database

router = APIRouter(prefix="/api/progress")


class Result(BaseModel):
    topic: str = Field(max_length=200)
    question: str = Field(max_length=2000)
    answer: str = Field(max_length=4000)
    correct: bool


class SaveRequest(BaseModel):
    deck: str = Field(max_length=300)
    source: Literal["quiz", "flashcards", "revision"]
    results: List[Result] = Field(min_length=1, max_length=50)


@router.post("/save")
def save(request: SaveRequest):
    database.save_attempts(request.deck, request.source,
                           [r.model_dump() for r in request.results])
    return {"saved": len(request.results)}


@router.get("/summary")
def get_summary():
    return database.summary()