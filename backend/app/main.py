from contextlib import asynccontextmanager
from pathlib import Path
import sqlite3
from typing import Optional
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.staticfiles import StaticFiles
from app.auth import get_current_user
from app.db import (
    _resolve_local_date,
    get_connection,
    get_dashboard_summary,
    get_db,
    get_user_streak_and_week,
    init_db,
    process_study_gamification,
)
from app.routers import analytics, decks, documents, quiz, spaces


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(title="Recallix", lifespan=lifespan)

# Register the API routes
app.include_router(documents.router)   # PDF extract and flashcards
app.include_router(decks.router)       # saved flashcard decks and ratings
app.include_router(quiz.router)        # quiz generation and scores
app.include_router(analytics.router)   # analytics and revision data
app.include_router(spaces.router)      # study spaces


# Test route to confirm the backend and SQLite database are alive
@app.get("/api/health")
def health():
    conn = get_connection()
    try:
        conn.execute("SELECT 1").fetchone()
    finally:
        conn.close()
    return {"status": "ok", "database": "ok"}


# Sync authenticated user metadata in development mode
@app.post("/api/users/sync")
def sync_user(current_user: dict = Depends(get_current_user)):
    return {
        "id": current_user["id"],
        "firebase_uid": current_user["firebase_uid"],
        "email": current_user["email"],
        "display_name": current_user["display_name"],
    }


# Dashboard aggregate stats, recent materials, and recent decks
@app.get("/api/dashboard")
def dashboard_summary(
    x_local_date: Optional[str] = Header(default=None, alias="X-Local-Date"),
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    return get_dashboard_summary(conn, current_user["id"], local_date=x_local_date)


# Record a completed 25-minute Pomodoro focus session
@app.post("/api/activity/focus")
def record_focus_session(
    x_local_date: Optional[str] = Header(default=None, alias="X-Local-Date"),
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    today_str = _resolve_local_date(x_local_date).isoformat()
    focus_count = conn.execute(
        "SELECT COUNT(*) FROM xp_events WHERE user_id = ? AND activity_type = 'focus' AND activity_date = ?",
        (current_user["id"], today_str),
    ).fetchone()[0]
    gam = process_study_gamification(
        conn,
        current_user["id"],
        "focus",
        f"focus:{today_str}:{focus_count + 1}",
        20,
        [],
        local_date=today_str,
    )
    res = get_user_streak_and_week(conn, current_user["id"], local_date=today_str)
    res["gamification"] = gam
    return res


# Return JSON 404 for unmatched /api/* routes instead of falling through to StaticFiles (HTTP 405)
@app.api_route(
    "/api/{unmatched_path:path}",
    methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    include_in_schema=False,
)
def api_not_found(unmatched_path: str):
    raise HTTPException(status_code=404, detail=f"API route '/api/{unmatched_path}' not found.")


class NoCacheStaticFiles(StaticFiles):
    """Ensure browser revalidates HTML, CSS, and JS modules on reload."""

    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "no-cache"
        return response


# Serve the frontend; keep this LAST
FRONTEND = Path(__file__).resolve().parents[2] / "frontend"
app.mount("/", NoCacheStaticFiles(directory=FRONTEND, html=True), name="frontend")