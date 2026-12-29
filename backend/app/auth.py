import os
import sqlite3
from typing import Annotated, Optional
from fastapi import Depends, Header, HTTPException
from app.db import get_db, upsert_user

LOCAL_DEV_UID = "local-dev-user"


def get_current_user(
    x_user_id: Annotated[Optional[str], Header(alias="X-User-Id")] = None,
    x_user_email: Annotated[Optional[str], Header(alias="X-User-Email")] = None,
    x_user_name: Annotated[Optional[str], Header(alias="X-User-Name")] = None,
    conn: sqlite3.Connection = Depends(get_db),
) -> dict:
    """
    Resolve the current user record for local development.

    SECURITY NOTICE (DEVELOPMENT ONLY):
    X-User-Id is an UNVERIFIED client-supplied identifier and does NOT provide
    authentication or security. Production deployments MUST NOT use this approach.

    TODO(auth): Replace this implementation with Firebase Admin SDK ID token
    verification using `Authorization: Bearer <token>` -> `verify_id_token()`.
    """
    env = os.getenv("RECALLIX_ENV", "development").strip().lower()
    if env == "production":
        raise HTTPException(
            status_code=500,
            detail="Unverified X-User-Id header is disabled in production. Configure Firebase ID token verification.",
        )

    uid = (x_user_id or "").strip()[:128] or LOCAL_DEV_UID
    email = (x_user_email or "").strip()[:255] or None
    display_name = (x_user_name or "").strip()[:120] or None

    return upsert_user(conn, firebase_uid=uid, email=email, display_name=display_name)

