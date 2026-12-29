import sqlite3
from typing import Optional
from fastapi import APIRouter, Depends, Header
from app import analytics as stats
from app.auth import get_current_user
from app.db import get_db

router = APIRouter(prefix="/api")


@router.get("/analytics")
def get_analytics(
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    return stats.analytics(conn, current_user["id"])


@router.get("/revision")
def get_revision(
    x_local_date: Optional[str] = Header(default=None, alias="X-Local-Date"),
    current_user: dict = Depends(get_current_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    return stats.revision(conn, current_user["id"], local_date=x_local_date)