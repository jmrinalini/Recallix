from datetime import date, timedelta
import json
import os
import sqlite3
from pathlib import Path
from typing import Iterator, Optional

DEFAULT_DB_PATH = Path(__file__).resolve().parents[1] / "recallix.db"


def get_db_path() -> Path:
    """Return the SQLite database file path (overridable via RECALLIX_DB_PATH for tests)."""
    custom_path = os.getenv("RECALLIX_DB_PATH")
    return Path(custom_path) if custom_path else DEFAULT_DB_PATH


def get_connection() -> sqlite3.Connection:
    """Open a SQLite connection with foreign-key enforcement enabled."""
    db_path = get_db_path()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def get_db() -> Iterator[sqlite3.Connection]:
    """FastAPI dependency yielding a connection per request."""
    conn = get_connection()
    try:
        yield conn
    finally:
        conn.close()


def init_db() -> None:
    """Create all SQLite tables and indexes if they do not already exist."""
    conn = get_connection()
    try:
        with conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    firebase_uid TEXT NOT NULL UNIQUE,
                    email TEXT,
                    display_name TEXT,
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS documents (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    filename TEXT NOT NULL,
                    page_count INTEGER NOT NULL DEFAULT 0,
                    character_count INTEGER NOT NULL DEFAULT 0,
                    file_size_bytes INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE(id, user_id)
                );

                CREATE TABLE IF NOT EXISTS flashcard_decks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    document_id INTEGER NOT NULL,
                    title TEXT NOT NULL,
                    card_count INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    last_accessed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY (document_id, user_id)
                        REFERENCES documents(id, user_id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS flashcards (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    deck_id INTEGER NOT NULL REFERENCES flashcard_decks(id) ON DELETE CASCADE,
                    card_order INTEGER NOT NULL,
                    question TEXT NOT NULL,
                    answer TEXT NOT NULL,
                    topic TEXT NOT NULL,
                    difficulty TEXT NOT NULL CHECK (difficulty IN ('Easy', 'Medium', 'Hard')),
                    rating TEXT CHECK (rating IN ('known', 'revision') OR rating IS NULL),
                    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS quiz_attempts (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    deck_id INTEGER REFERENCES flashcard_decks(id) ON DELETE SET NULL,
                    status TEXT NOT NULL DEFAULT 'completed',
                    started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    completed_at TEXT
                );

                CREATE TABLE IF NOT EXISTS quiz_scores (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    attempt_id INTEGER NOT NULL UNIQUE REFERENCES quiz_attempts(id) ON DELETE CASCADE,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    deck_id INTEGER REFERENCES flashcard_decks(id) ON DELETE SET NULL,
                    total_questions INTEGER NOT NULL,
                    correct_answers INTEGER NOT NULL,
                    wrong_answers INTEGER NOT NULL,
                    score_percent REAL NOT NULL,
                    wrong_questions_json TEXT NOT NULL DEFAULT '[]',
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_documents_user_created
                    ON documents(user_id, created_at DESC);

                CREATE INDEX IF NOT EXISTS idx_decks_user_accessed
                    ON flashcard_decks(user_id, last_accessed_at DESC);

                CREATE INDEX IF NOT EXISTS idx_flashcards_deck_order
                    ON flashcards(deck_id, card_order);

                CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user_started
                    ON quiz_attempts(user_id, started_at DESC);

                CREATE INDEX IF NOT EXISTS idx_quiz_scores_user_created
                    ON quiz_scores(user_id, created_at DESC);

                CREATE TABLE IF NOT EXISTS study_spaces (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    name TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_study_spaces_user_created
                    ON study_spaces(user_id, created_at DESC);

                CREATE TABLE IF NOT EXISTS daily_study_activity (
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    activity_date TEXT NOT NULL,
                    action_count INTEGER NOT NULL DEFAULT 1,
                    PRIMARY KEY (user_id, activity_date)
                );

                CREATE TABLE IF NOT EXISTS user_gamification (
                    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                    total_xp INTEGER NOT NULL DEFAULT 0,
                    streak_freezes INTEGER NOT NULL DEFAULT 0,
                    last_freeze_milestone INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS xp_events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    event_key TEXT NOT NULL,
                    activity_type TEXT NOT NULL,
                    xp_amount INTEGER NOT NULL,
                    activity_date TEXT NOT NULL,
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE(user_id, event_key)
                );

                CREATE TABLE IF NOT EXISTS daily_missions (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    mission_date TEXT NOT NULL,
                    mission_key TEXT NOT NULL,
                    title TEXT NOT NULL,
                    target_count INTEGER NOT NULL,
                    current_count INTEGER NOT NULL DEFAULT 0,
                    xp_reward INTEGER NOT NULL,
                    completed_at TEXT,
                    UNIQUE(user_id, mission_date, mission_key)
                );

                CREATE TABLE IF NOT EXISTS streak_freeze_uses (
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    freeze_date TEXT NOT NULL,
                    PRIMARY KEY (user_id, freeze_date)
                );

                CREATE TABLE IF NOT EXISTS user_achievements (
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    achievement_key TEXT NOT NULL,
                    unlocked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (user_id, achievement_key)
                );

                CREATE TABLE IF NOT EXISTS card_review_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    card_id INTEGER NOT NULL REFERENCES flashcards(id) ON DELETE CASCADE,
                    quality TEXT NOT NULL CHECK (quality IN ('again', 'hard', 'good', 'easy')),
                    interval_days REAL NOT NULL,
                    next_review_date TEXT NOT NULL,
                    reviewed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                );

                CREATE INDEX IF NOT EXISTS idx_card_review_history_user
                    ON card_review_history(user_id, reviewed_at DESC);
                """
            )
            _ensure_column(
                conn,
                "documents",
                "space_id",
                "INTEGER REFERENCES study_spaces(id) ON DELETE SET NULL",
            )
            _ensure_column(
                conn,
                "flashcard_decks",
                "space_id",
                "INTEGER REFERENCES study_spaces(id) ON DELETE SET NULL",
            )
            _ensure_column(conn, "flashcards", "sr_interval_days", "REAL NOT NULL DEFAULT 0")
            _ensure_column(conn, "flashcards", "sr_ease_factor", "REAL NOT NULL DEFAULT 2.5")
            _ensure_column(conn, "flashcards", "sr_repetitions", "INTEGER NOT NULL DEFAULT 0")
            _ensure_column(conn, "flashcards", "sr_lapses", "INTEGER NOT NULL DEFAULT 0")
            _ensure_column(conn, "flashcards", "next_review_date", "TEXT")
            _ensure_column(conn, "flashcards", "last_reviewed_at", "TEXT")
            conn.executescript(
                """
                CREATE INDEX IF NOT EXISTS idx_documents_user_space
                    ON documents(user_id, space_id);

                CREATE INDEX IF NOT EXISTS idx_decks_user_space
                    ON flashcard_decks(user_id, space_id);
                """
            )
            _backfill_daily_activity(conn)
    finally:
        conn.close()


def _ensure_column(
    conn: sqlite3.Connection,
    table_name: str,
    column_name: str,
    column_def: str,
) -> None:
    """Safely add a column to an existing table if it does not already exist."""
    cols = {
        row["name"]
        for row in conn.execute(f"PRAGMA table_info({table_name})").fetchall()
    }
    if column_name not in cols:
        conn.execute(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {column_def}")


def _backfill_daily_activity(conn: sqlite3.Connection) -> None:
    """Seed daily_study_activity once for existing users who have prior history."""
    users = conn.execute(
        """
        SELECT u.id
        FROM users u
        WHERE NOT EXISTS (
            SELECT 1 FROM daily_study_activity dsa WHERE dsa.user_id = u.id
        )
        """
    ).fetchall()

    for (user_id,) in users:
        counts = {}
        for day, cnt in conn.execute(
            "SELECT date(created_at, 'localtime'), COUNT(*) FROM documents WHERE user_id = ? GROUP BY 1",
            (user_id,),
        ):
            if day:
                counts[day] = counts.get(day, 0) + cnt

        for day, cnt in conn.execute(
            "SELECT date(created_at, 'localtime'), COUNT(*) FROM quiz_scores WHERE user_id = ? GROUP BY 1",
            (user_id,),
        ):
            if day:
                counts[day] = counts.get(day, 0) + cnt

        for day, cnt in conn.execute(
            """
            SELECT date(f.updated_at, 'localtime'), COUNT(*)
            FROM flashcards f
            JOIN flashcard_decks d ON d.id = f.deck_id
            WHERE d.user_id = ? AND f.rating IS NOT NULL
            GROUP BY 1
            """,
            (user_id,),
        ):
            if day:
                counts[day] = counts.get(day, 0) + cnt

        for day, cnt in counts.items():
            conn.execute(
                """
                INSERT OR IGNORE INTO daily_study_activity (user_id, activity_date, action_count)
                VALUES (?, ?, ?)
                """,
                (user_id, day, cnt),
            )


def upsert_user(
    conn: sqlite3.Connection,
    firebase_uid: str,
    email: Optional[str] = None,
    display_name: Optional[str] = None,
) -> dict:
    """Insert or update a user record keyed by firebase_uid and return it."""
    with conn:
        conn.execute(
            """
            INSERT INTO users (firebase_uid, email, display_name)
            VALUES (?, ?, ?)
            ON CONFLICT(firebase_uid) DO UPDATE SET
                email = COALESCE(excluded.email, users.email),
                display_name = COALESCE(excluded.display_name, users.display_name)
            """,
            (firebase_uid, email, display_name),
        )

    row = conn.execute(
        "SELECT id, firebase_uid, email, display_name, created_at FROM users WHERE firebase_uid = ?",
        (firebase_uid,),
    ).fetchone()
    return dict(row)


def _resolve_local_date(local_date: Optional[str] = None) -> date:
    """Parse an optional YYYY-MM-DD client local date, defaulting to server local today."""
    if local_date:
        try:
            return date.fromisoformat(local_date.strip()[:10])
        except ValueError:
            pass
    return date.today()


def record_study_activity(
    conn: sqlite3.Connection,
    user_id: int,
    activity_date: Optional[str] = None,
    count: int = 1,
) -> None:
    """Increment the user's daily study action count for streak and weekly tracking."""
    day = _resolve_local_date(activity_date).isoformat()
    with conn:
        conn.execute(
            """
            INSERT INTO daily_study_activity (user_id, activity_date, action_count)
            VALUES (?, ?, ?)
            ON CONFLICT(user_id, activity_date) DO UPDATE SET
                action_count = daily_study_activity.action_count + excluded.action_count
            """,
            (user_id, day, count),
        )


def get_user_streak_and_week(
    conn: sqlite3.Connection,
    user_id: int,
    local_date: Optional[str] = None,
) -> dict:
    """Compute reliable current/longest study streaks and last-7-day activity counts."""
    rows = conn.execute(
        "SELECT activity_date, action_count FROM daily_study_activity WHERE user_id = ?",
        (user_id,),
    ).fetchall()
    freeze_rows = conn.execute(
        "SELECT freeze_date FROM streak_freeze_uses WHERE user_id = ?",
        (user_id,),
    ).fetchall()
    frozen_dates = {row["freeze_date"] for row in freeze_rows}

    counts = {row["activity_date"]: row["action_count"] for row in rows}
    active_dates = set()
    for day, cnt in counts.items():
        if cnt > 0:
            try:
                date.fromisoformat(day)
                active_dates.add(day)
            except ValueError:
                continue

    covered_dates = active_dates | frozen_dates
    today = _resolve_local_date(local_date)
    week = []
    for back in range(6, -1, -1):
        day_obj = today - timedelta(days=back)
        day_str = day_obj.isoformat()
        day_count = counts.get(day_str, 0)
        week.append(
            {
                "date": day_str,
                "label": day_obj.strftime("%a"),
                "activity": day_count,
                "active": day_count > 0,
                "frozen": day_str in frozen_dates and day_count == 0,
                "is_today": back == 0,
            }
        )

    today_str = today.isoformat()
    yesterday_str = (today - timedelta(days=1)).isoformat()
    studied_today = today_str in active_dates

    current = 0
    cursor = None
    if today_str in covered_dates:
        cursor = today
    elif yesterday_str in covered_dates:
        cursor = today - timedelta(days=1)

    while cursor is not None and cursor.isoformat() in covered_dates:
        current += 1
        cursor -= timedelta(days=1)

    longest = 0
    run = 0
    prev_day = None
    for day_str in sorted(covered_dates):
        try:
            day_obj = date.fromisoformat(day_str)
        except ValueError:
            continue
        if prev_day is not None and day_obj == prev_day + timedelta(days=1):
            run += 1
        else:
            run = 1
        if run > longest:
            longest = run
        prev_day = day_obj

    return {
        "streak": {
            "current": current,
            "longest": longest,
            "total_active_days": len(active_dates),
            "studied_today": studied_today,
        },
        "week": week,
    }


def _activity_level(count: int) -> int:
    """Map daily action count to a 0-4 heatmap intensity level."""
    if count <= 0:
        return 0
    if count <= 2:
        return 1
    if count <= 5:
        return 2
    if count <= 9:
        return 3
    return 4


def get_user_activity_heatmap(
    conn: sqlite3.Connection,
    user_id: int,
    weeks: int = 12,
) -> dict:
    """Return actual daily study activity for a GitHub-style heatmap grid."""
    rows = conn.execute(
        "SELECT activity_date, action_count FROM daily_study_activity WHERE user_id = ?",
        (user_id,),
    ).fetchall()
    counts = {row["activity_date"]: int(row["action_count"] or 0) for row in rows}
    total_active_days = sum(1 for cnt in counts.values() if cnt > 0)

    today = date.today()
    # Align grid start to Sunday (Sunday=0 .. Saturday=6) so columns match calendar weeks
    today_sun_idx = (today.weekday() + 1) % 7
    current_week_sunday = today - timedelta(days=today_sun_idx)
    start_day = current_week_sunday - timedelta(days=(max(1, weeks) - 1) * 7)

    days = []
    total_actions_window = 0
    cursor = start_day
    while cursor <= today:
        day_str = cursor.isoformat()
        cnt = max(0, counts.get(day_str, 0))
        total_actions_window += cnt
        days.append(
            {
                "date": day_str,
                "count": cnt,
                "level": _activity_level(cnt),
                "weekday": (cursor.weekday() + 1) % 7,
                "is_today": cursor == today,
            }
        )
        cursor += timedelta(days=1)

    return {
        "days": days,
        "weeks": weeks,
        "total_active_days": total_active_days,
        "total_actions": total_actions_window,
    }


def list_user_spaces(conn: sqlite3.Connection, user_id: int) -> list:
    """List study spaces owned by user_id with document and deck counts."""
    rows = conn.execute(
        """
        SELECT
            s.id,
            s.name,
            s.description,
            s.created_at,
            (SELECT COUNT(*) FROM documents d WHERE d.space_id = s.id AND d.user_id = s.user_id) AS document_count,
            (SELECT COUNT(*) FROM flashcard_decks fd WHERE fd.space_id = s.id AND fd.user_id = s.user_id) AS deck_count
        FROM study_spaces s
        WHERE s.user_id = ?
        ORDER BY s.created_at DESC, s.id DESC
        """,
        (user_id,),
    ).fetchall()
    return [dict(row) for row in rows]


def create_user_space(
    conn: sqlite3.Connection,
    user_id: int,
    name: str,
    description: str = "",
) -> dict:
    """Create a study space for user_id."""
    with conn:
        cur = conn.execute(
            "INSERT INTO study_spaces (user_id, name, description) VALUES (?, ?, ?)",
            (user_id, name, description),
        )
        space_id = cur.lastrowid

    row = conn.execute(
        "SELECT id, name, description, created_at FROM study_spaces WHERE id = ? AND user_id = ?",
        (space_id, user_id),
    ).fetchone()
    item = dict(row)
    item["document_count"] = 0
    item["deck_count"] = 0
    return item


def update_user_space(
    conn: sqlite3.Connection,
    user_id: int,
    space_id: int,
    name: str,
    description: str = "",
) -> Optional[dict]:
    """Rename or update a study space owned by user_id."""
    with conn:
        cur = conn.execute(
            """
            UPDATE study_spaces
            SET name = ?, description = ?
            WHERE id = ? AND user_id = ?
            """,
            (name, description, space_id, user_id),
        )
        if cur.rowcount == 0:
            return None

    spaces = list_user_spaces(conn, user_id)
    for item in spaces:
        if item["id"] == space_id:
            return item
    return None


def delete_user_space(conn: sqlite3.Connection, user_id: int, space_id: int) -> bool:
    """Delete a study space owned by user_id (unassigns linked documents and decks)."""
    with conn:
        cur = conn.execute(
            "DELETE FROM study_spaces WHERE id = ? AND user_id = ?",
            (space_id, user_id),
        )
    return cur.rowcount > 0


def save_document_and_deck(
    conn: sqlite3.Connection,
    user_id: int,
    filename: str,
    page_count: int,
    character_count: int,
    file_size_bytes: int,
    cards: list,
    space_id: Optional[int] = None,
) -> dict:
    """Persist a document, its flashcard deck, and all flashcards in one transaction."""
    if space_id is not None:
        owned_space = conn.execute(
            "SELECT id FROM study_spaces WHERE id = ? AND user_id = ?",
            (space_id, user_id),
        ).fetchone()
        if not owned_space:
            raise ValueError("Study space not found.")

    saved_cards = []
    today_str = date.today().isoformat()
    with conn:
        doc_cur = conn.execute(
            """
            INSERT INTO documents (user_id, space_id, filename, page_count, character_count, file_size_bytes)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (user_id, space_id, filename, page_count, character_count, file_size_bytes),
        )
        document_id = doc_cur.lastrowid

        deck_cur = conn.execute(
            """
            INSERT INTO flashcard_decks (user_id, document_id, space_id, title, card_count)
            VALUES (?, ?, ?, ?, ?)
            """,
            (user_id, document_id, space_id, filename, len(cards)),
        )
        deck_id = deck_cur.lastrowid

        for idx, card in enumerate(cards):
            card_cur = conn.execute(
                """
                INSERT INTO flashcards (deck_id, card_order, question, answer, topic, difficulty)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    deck_id,
                    idx,
                    card["question"],
                    card["answer"],
                    card["topic"],
                    card["difficulty"],
                ),
            )
            saved_cards.append(
                {
                    "id": card_cur.lastrowid,
                    "question": card["question"],
                    "answer": card["answer"],
                    "topic": card["topic"],
                    "difficulty": card["difficulty"],
                    "rating": None,
                }
            )

        conn.execute(
            """
            INSERT INTO daily_study_activity (user_id, activity_date, action_count)
            VALUES (?, ?, 1)
            ON CONFLICT(user_id, activity_date) DO UPDATE SET
                action_count = daily_study_activity.action_count + 1
            """,
            (user_id, today_str),
        )

    return {
        "document_id": document_id,
        "deck_id": deck_id,
        "space_id": space_id,
        "filename": filename,
        "cards": saved_cards,
    }


def list_user_documents(
    conn: sqlite3.Connection,
    user_id: int,
    space_id: Optional[int] = None,
    unassigned_only: bool = False,
) -> list:
    """List uploaded documents for user_id with space and deck metadata."""
    where_clauses = ["doc.user_id = ?"]
    params = [user_id]
    if unassigned_only:
        where_clauses.append("doc.space_id IS NULL")
    elif space_id is not None:
        where_clauses.append("doc.space_id = ?")
        params.append(space_id)

    rows = conn.execute(
        f"""
        SELECT
            doc.id,
            doc.space_id,
            s.name AS space_name,
            doc.filename,
            doc.page_count,
            doc.character_count,
            doc.file_size_bytes,
            doc.created_at,
            d.id AS deck_id,
            COALESCE(d.card_count, 0) AS card_count,
            COALESCE(SUM(CASE WHEN f.rating = 'known' THEN 1 ELSE 0 END), 0) AS known_count
        FROM documents doc
        LEFT JOIN study_spaces s ON s.id = doc.space_id AND s.user_id = doc.user_id
        LEFT JOIN flashcard_decks d ON d.document_id = doc.id AND d.user_id = doc.user_id
        LEFT JOIN flashcards f ON f.deck_id = d.id
        WHERE {' AND '.join(where_clauses)}
        GROUP BY doc.id
        ORDER BY doc.created_at DESC, doc.id DESC
        """,
        params,
    ).fetchall()
    return [dict(row) for row in rows]


def assign_document_space(
    conn: sqlite3.Connection,
    user_id: int,
    document_id: int,
    space_id: Optional[int],
) -> Optional[dict]:
    """Assign a document (and its linked flashcard deck) to a study space or unassign it."""
    doc_row = conn.execute(
        "SELECT id FROM documents WHERE id = ? AND user_id = ?",
        (document_id, user_id),
    ).fetchone()
    if not doc_row:
        return None

    if space_id is not None:
        space_row = conn.execute(
            "SELECT id FROM study_spaces WHERE id = ? AND user_id = ?",
            (space_id, user_id),
        ).fetchone()
        if not space_row:
            raise ValueError("Study space not found.")

    with conn:
        conn.execute(
            "UPDATE documents SET space_id = ? WHERE id = ? AND user_id = ?",
            (space_id, document_id, user_id),
        )
        conn.execute(
            "UPDATE flashcard_decks SET space_id = ? WHERE document_id = ? AND user_id = ?",
            (space_id, document_id, user_id),
        )

    docs = list_user_documents(conn, user_id)
    for item in docs:
        if item["id"] == document_id:
            return item
    return None


def delete_user_document(conn: sqlite3.Connection, user_id: int, document_id: int) -> bool:
    """Delete a document owned by user_id (cascades to its deck and flashcards)."""
    with conn:
        cur = conn.execute(
            "DELETE FROM documents WHERE id = ? AND user_id = ?",
            (document_id, user_id),
        )
    return cur.rowcount > 0


def list_user_decks(conn: sqlite3.Connection, user_id: int) -> list:
    """List all flashcard decks belonging to user_id, newest accessed first."""
    rows = conn.execute(
        """
        SELECT
            d.id AS deck_id,
            d.document_id,
            d.space_id,
            s.name AS space_name,
            d.title,
            doc.filename,
            d.card_count,
            d.created_at,
            d.last_accessed_at,
            COALESCE(SUM(CASE WHEN f.rating = 'known' THEN 1 ELSE 0 END), 0) AS known_count,
            COALESCE(SUM(CASE WHEN f.rating = 'revision' THEN 1 ELSE 0 END), 0) AS revision_count
        FROM flashcard_decks d
        JOIN documents doc ON doc.id = d.document_id AND doc.user_id = d.user_id
        LEFT JOIN study_spaces s ON s.id = d.space_id AND s.user_id = d.user_id
        LEFT JOIN flashcards f ON f.deck_id = d.id
        WHERE d.user_id = ?
        GROUP BY d.id
        ORDER BY d.last_accessed_at DESC, d.id DESC
        """,
        (user_id,),
    ).fetchall()
    return [dict(row) for row in rows]


def get_user_deck(conn: sqlite3.Connection, user_id: int, deck_id: int) -> Optional[dict]:
    """Fetch a single deck and its flashcards if owned by user_id."""
    deck_row = conn.execute(
        """
        SELECT
            d.id AS deck_id,
            d.document_id,
            d.title,
            doc.filename,
            d.card_count,
            d.created_at,
            d.last_accessed_at
        FROM flashcard_decks d
        JOIN documents doc ON doc.id = d.document_id AND doc.user_id = d.user_id
        WHERE d.id = ? AND d.user_id = ?
        """,
        (deck_id, user_id),
    ).fetchone()
    if not deck_row:
        return None

    with conn:
        conn.execute(
            "UPDATE flashcard_decks SET last_accessed_at = CURRENT_TIMESTAMP WHERE id = ? AND user_id = ?",
            (deck_id, user_id),
        )

    card_rows = conn.execute(
        """
        SELECT id, question, answer, topic, difficulty, rating
        FROM flashcards
        WHERE deck_id = ?
        ORDER BY card_order ASC, id ASC
        """,
        (deck_id,),
    ).fetchall()

    deck = dict(deck_row)
    deck["cards"] = [dict(row) for row in card_rows]
    return deck


def update_flashcard_rating(
    conn: sqlite3.Connection,
    user_id: int,
    card_id: int,
    rating: Optional[str],
) -> Optional[dict]:
    """Update a flashcard's self-rating if its deck belongs to user_id."""
    owner_row = conn.execute(
        """
        SELECT f.id, f.deck_id, f.rating AS prev_rating
        FROM flashcards f
        JOIN flashcard_decks d ON d.id = f.deck_id
        WHERE f.id = ? AND d.user_id = ?
        """,
        (card_id, user_id),
    ).fetchone()
    if not owner_row:
        return None

    changed = owner_row["prev_rating"] != rating

    with conn:
        conn.execute(
            """
            UPDATE flashcards
            SET rating = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (rating, card_id),
        )
        conn.execute(
            """
            UPDATE flashcard_decks
            SET last_accessed_at = CURRENT_TIMESTAMP
            WHERE id = ? AND user_id = ?
            """,
            (owner_row["deck_id"], user_id),
        )

    return {
        "id": card_id,
        "deck_id": owner_row["deck_id"],
        "rating": rating,
        "changed": changed,
    }


def delete_user_deck(conn: sqlite3.Connection, user_id: int, deck_id: int) -> bool:
    """Delete a deck owned by user_id. Returns True if a row was deleted."""
    with conn:
        cur = conn.execute(
            "DELETE FROM flashcard_decks WHERE id = ? AND user_id = ?",
            (deck_id, user_id),
        )
    return cur.rowcount > 0


def save_quiz_result(
    conn: sqlite3.Connection,
    user_id: int,
    deck_id: Optional[int],
    total_questions: int,
    correct_answers: int,
    wrong_answers: int,
    score_percent: float,
    wrong_questions: list,
) -> dict:
    """Create a quiz attempt and its score summary in one transaction."""
    if deck_id is not None:
        owned_deck = conn.execute(
            "SELECT id FROM flashcard_decks WHERE id = ? AND user_id = ?",
            (deck_id, user_id),
        ).fetchone()
        if not owned_deck:
            raise ValueError("Flashcard deck not found.")

    wrong_json = json.dumps(wrong_questions)
    with conn:
        attempt_cur = conn.execute(
            """
            INSERT INTO quiz_attempts (user_id, deck_id, status, completed_at)
            VALUES (?, ?, 'completed', CURRENT_TIMESTAMP)
            """,
            (user_id, deck_id),
        )
        attempt_id = attempt_cur.lastrowid

        score_cur = conn.execute(
            """
            INSERT INTO quiz_scores (
                attempt_id,
                user_id,
                deck_id,
                total_questions,
                correct_answers,
                wrong_answers,
                score_percent,
                wrong_questions_json
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                attempt_id,
                user_id,
                deck_id,
                total_questions,
                correct_answers,
                wrong_answers,
                score_percent,
                wrong_json,
            ),
        )
        score_id = score_cur.lastrowid

    row = conn.execute(
        """
        SELECT
            qs.id,
            qs.attempt_id,
            qs.deck_id,
            d.title AS deck_title,
            qs.total_questions,
            qs.correct_answers,
            qs.wrong_answers,
            qs.score_percent,
            qs.wrong_questions_json,
            qs.created_at
        FROM quiz_scores qs
        LEFT JOIN flashcard_decks d ON d.id = qs.deck_id
        WHERE qs.id = ?
        """,
        (score_id,),
    ).fetchone()

    item = dict(row)
    item["wrong_questions"] = json.loads(item.pop("wrong_questions_json") or "[]")
    return item


def list_user_quiz_scores(conn: sqlite3.Connection, user_id: int, limit: int = 10) -> list:
    """Return recent quiz score summaries for user_id."""
    rows = conn.execute(
        """
        SELECT
            qs.id,
            qs.attempt_id,
            qs.deck_id,
            d.title AS deck_title,
            qs.total_questions,
            qs.correct_answers,
            qs.wrong_answers,
            qs.score_percent,
            qs.wrong_questions_json,
            qs.created_at
        FROM quiz_scores qs
        LEFT JOIN flashcard_decks d ON d.id = qs.deck_id
        WHERE qs.user_id = ?
        ORDER BY qs.created_at DESC, qs.id DESC
        LIMIT ?
        """,
        (user_id, limit),
    ).fetchall()

    results = []
    for row in rows:
        item = dict(row)
        try:
            item["wrong_questions"] = json.loads(item.pop("wrong_questions_json") or "[]")
        except Exception:
            item["wrong_questions"] = []
        results.append(item)
    return results


def get_dashboard_summary(
    conn: sqlite3.Connection,
    user_id: int,
    local_date: Optional[str] = None,
) -> dict:
    """Compute real dashboard statistics, recent materials, and recent decks for user_id."""
    materials_uploaded = conn.execute(
        "SELECT COUNT(*) FROM documents WHERE user_id = ?",
        (user_id,),
    ).fetchone()[0]

    card_totals = conn.execute(
        """
        SELECT
            COUNT(f.id) AS total_cards,
            COALESCE(SUM(CASE WHEN f.rating = 'known' THEN 1 ELSE 0 END), 0) AS mastered_cards,
            COALESCE(SUM(CASE WHEN f.rating = 'revision' THEN 1 ELSE 0 END), 0) AS revision_cards
        FROM flashcards f
        JOIN flashcard_decks d ON d.id = f.deck_id
        WHERE d.user_id = ?
        """,
        (user_id,),
    ).fetchone()

    flashcards_generated = card_totals["total_cards"] or 0
    cards_mastered = card_totals["mastered_cards"] or 0
    cards_revision = card_totals["revision_cards"] or 0
    learning_progress = (
        round((cards_mastered / flashcards_generated) * 100)
        if flashcards_generated > 0
        else 0
    )

    decks_count = conn.execute(
        "SELECT COUNT(*) FROM flashcard_decks WHERE user_id = ?",
        (user_id,),
    ).fetchone()[0]

    quiz_row = conn.execute(
        """
        SELECT
            COUNT(*) AS quizzes_taken,
            COALESCE(ROUND(AVG(score_percent), 0), 0) AS average_quiz_score
        FROM quiz_scores
        WHERE user_id = ?
        """,
        (user_id,),
    ).fetchone()

    material_rows = conn.execute(
        """
        SELECT
            doc.id,
            doc.filename,
            doc.page_count,
            doc.file_size_bytes,
            doc.created_at,
            COALESCE(d.card_count, 0) AS card_count
        FROM documents doc
        LEFT JOIN flashcard_decks d ON d.document_id = doc.id AND d.user_id = doc.user_id
        WHERE doc.user_id = ?
        ORDER BY doc.created_at DESC, doc.id DESC
        LIMIT 5
        """,
        (user_id,),
    ).fetchall()

    deck_rows = conn.execute(
        """
        SELECT
            d.id AS deck_id,
            d.title,
            doc.filename,
            d.card_count,
            d.last_accessed_at,
            COALESCE(SUM(CASE WHEN f.rating = 'known' THEN 1 ELSE 0 END), 0) AS known_count
        FROM flashcard_decks d
        JOIN documents doc ON doc.id = d.document_id AND doc.user_id = d.user_id
        LEFT JOIN flashcards f ON f.deck_id = d.id
        WHERE d.user_id = ?
        GROUP BY d.id
        ORDER BY d.last_accessed_at DESC, d.id DESC
        LIMIT 5
        """,
        (user_id,),
    ).fetchall()

    recent_decks = []
    for row in deck_rows:
        item = dict(row)
        total = item["card_count"] or 0
        known = item["known_count"] or 0
        item["progress"] = round((known / total) * 100) if total > 0 else 0
        recent_decks.append(item)

    streak_data = get_user_streak_and_week(conn, user_id, local_date=local_date)

    # Real recent activity feed across uploads, quiz attempts, and flashcard reviews
    activity_events = []

    for row in material_rows:
        activity_events.append(
            {
                "type": "upload",
                "title": f"Uploaded {row['filename']}",
                "detail": f"{int(row['card_count'] or 0)} flashcards generated",
                "timestamp": row["created_at"] or "",
                "href": "#documents",
            }
        )

    quiz_activity_rows = conn.execute(
        """
        SELECT
            qs.id,
            qs.deck_id,
            d.title AS deck_title,
            qs.correct_answers,
            qs.total_questions,
            qs.score_percent,
            qs.created_at
        FROM quiz_scores qs
        LEFT JOIN flashcard_decks d ON d.id = qs.deck_id
        WHERE qs.user_id = ?
        ORDER BY qs.created_at DESC, qs.id DESC
        LIMIT 5
        """,
        (user_id,),
    ).fetchall()
    for row in quiz_activity_rows:
        deck_label = row["deck_title"] or "Study Deck"
        pct = round(float(row["score_percent"] or 0))
        activity_events.append(
            {
                "type": "quiz",
                "deck_id": row["deck_id"],
                "title": f"Completed quiz on {deck_label}",
                "detail": f"{int(row['correct_answers'] or 0)}/{int(row['total_questions'] or 0)} correct ({pct}%)",
                "timestamp": row["created_at"] or "",
                "href": "#quiz",
            }
        )

    flashcard_activity_rows = conn.execute(
        """
        SELECT
            f.id,
            f.rating,
            f.topic,
            f.updated_at,
            d.id AS deck_id,
            d.title AS deck_title
        FROM flashcards f
        JOIN flashcard_decks d ON d.id = f.deck_id
        WHERE d.user_id = ? AND f.rating IN ('known', 'revision')
        ORDER BY f.updated_at DESC, f.id DESC
        LIMIT 5
        """,
        (user_id,),
    ).fetchall()
    for row in flashcard_activity_rows:
        action_label = "Mastered card" if row["rating"] == "known" else "Marked for revision"
        topic_label = row["topic"] or "General"
        deck_label = row["deck_title"] or "Study Deck"
        activity_events.append(
            {
                "type": "flashcard",
                "rating": row["rating"],
                "deck_id": row["deck_id"],
                "title": f"{action_label} · {topic_label}",
                "detail": deck_label,
                "timestamp": row["updated_at"] or "",
                "href": "#flashcards" if row["rating"] == "known" else "#revision",
            }
        )

    activity_events.sort(key=lambda item: item["timestamp"], reverse=True)

    gamification = get_gamification_summary(
        conn, user_id, local_date=local_date, streak_data=streak_data
    )
    due_summary = get_due_revision_summary(conn, user_id, local_date=local_date)

    return {
        "stats": {
            "materials_uploaded": materials_uploaded,
            "flashcards_generated": flashcards_generated,
            "cards_mastered": cards_mastered,
            "cards_revision": cards_revision,
            "learning_progress": learning_progress,
            "decks_count": decks_count,
            "quizzes_taken": quiz_row["quizzes_taken"] or 0,
            "average_quiz_score": int(quiz_row["average_quiz_score"] or 0),
        },
        "streak": streak_data["streak"],
        "week": streak_data["week"],
        "recent_materials": [dict(r) for r in material_rows],
        "recent_decks": recent_decks,
        "recent_activity": activity_events[:6],
        "gamification": gamification,
        "due_summary": due_summary,
    }


def get_due_revision_summary(
    conn: sqlite3.Connection,
    user_id: int,
    local_date: Optional[str] = None,
) -> dict:
    """Return count of cards due today for spaced repetition plus next upcoming due date."""
    today_str = _resolve_local_date(local_date).isoformat()
    due_today = conn.execute(
        """
        SELECT COUNT(f.id)
        FROM flashcards f
        JOIN flashcard_decks d ON d.id = f.deck_id
        WHERE d.user_id = ?
          AND (
            f.rating = 'revision'
            OR (f.next_review_date IS NOT NULL AND f.next_review_date <= ?)
          )
        """,
        (user_id, today_str),
    ).fetchone()[0]

    next_row = conn.execute(
        """
        SELECT f.next_review_date, COUNT(f.id) AS cnt
        FROM flashcards f
        JOIN flashcard_decks d ON d.id = f.deck_id
        WHERE d.user_id = ?
          AND f.next_review_date IS NOT NULL
          AND f.next_review_date > ?
        GROUP BY f.next_review_date
        ORDER BY f.next_review_date ASC
        LIMIT 1
        """,
        (user_id, today_str),
    ).fetchone()

    return {
        "due_today": int(due_today or 0),
        "next_due_date": next_row["next_review_date"] if next_row else None,
        "next_due_count": int(next_row["cnt"]) if next_row else 0,
    }


def review_flashcard_sr(
    conn: sqlite3.Connection,
    user_id: int,
    card_id: int,
    quality: str,
    local_date: Optional[str] = None,
) -> Optional[dict]:
    """Schedule a flashcard's next spaced-repetition review using SM-2-inspired intervals."""
    row = conn.execute(
        """
        SELECT f.id, f.deck_id, f.sr_interval_days, f.sr_ease_factor, f.sr_repetitions, f.sr_lapses
        FROM flashcards f
        JOIN flashcard_decks d ON d.id = f.deck_id
        WHERE f.id = ? AND d.user_id = ?
        """,
        (card_id, user_id),
    ).fetchone()
    if not row:
        return None

    today_obj = _resolve_local_date(local_date)
    interval = float(row["sr_interval_days"] or 0)
    ease = float(row["sr_ease_factor"] or 2.5)
    reps = int(row["sr_repetitions"] or 0)
    lapses = int(row["sr_lapses"] or 0)

    if quality == "again":
        reps = 0
        lapses += 1
        new_interval = 0.0
        ease = max(1.3, ease - 0.2)
        new_rating = "revision"
    elif quality == "hard":
        reps = max(1, reps)
        new_interval = 1.0 if interval < 1 else max(1.0, round(interval * 1.2, 1))
        ease = max(1.3, ease - 0.15)
        new_rating = "revision"
    elif quality == "good":
        if reps == 0:
            new_interval = 1.0
        elif reps == 1:
            new_interval = 6.0
        else:
            new_interval = max(1.0, round(interval * ease, 1))
        reps += 1
        new_rating = "known"
    else:  # easy
        if reps == 0:
            new_interval = 4.0
        elif reps == 1:
            new_interval = 8.0
        else:
            new_interval = max(4.0, round(interval * ease * 1.3, 1))
        reps += 1
        ease = min(3.0, ease + 0.15)
        new_rating = "known"

    next_date = (today_obj + timedelta(days=round(new_interval))).isoformat()

    with conn:
        conn.execute(
            """
            UPDATE flashcards
            SET rating = ?,
                sr_interval_days = ?,
                sr_ease_factor = ?,
                sr_repetitions = ?,
                sr_lapses = ?,
                next_review_date = ?,
                last_reviewed_at = CURRENT_TIMESTAMP,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            """,
            (new_rating, new_interval, ease, reps, lapses, next_date, card_id),
        )
        conn.execute(
            """
            INSERT INTO card_review_history
                (user_id, card_id, quality, interval_days, next_review_date)
            VALUES (?, ?, ?, ?, ?)
            """,
            (user_id, card_id, quality, new_interval, next_date),
        )
        conn.execute(
            """
            UPDATE flashcard_decks
            SET last_accessed_at = CURRENT_TIMESTAMP
            WHERE id = ? AND user_id = ?
            """,
            (row["deck_id"], user_id),
        )

    return {
        "id": card_id,
        "deck_id": row["deck_id"],
        "quality": quality,
        "rating": new_rating,
        "interval_days": new_interval,
        "next_review_date": next_date,
        "repetitions": reps,
        "ease_factor": round(ease, 2),
    }


# ==========================================================================
# Gamification Engine (XP, Levels, Daily Missions, Streak Freeze, Badges)
# ==========================================================================

LEVELS = [
    ("Beginner", 0),
    ("Learner", 100),
    ("Focused Scholar", 300),
    ("Knowledge Seeker", 700),
    ("Master Scholar", 1500),
]

ACHIEVEMENTS_CATALOG = [
    {
        "key": "first_upload",
        "title": "First Steps",
        "desc": "Upload your first study document",
        "icon": "file-up",
        "tone": "emerald",
        "xp": 25,
    },
    {
        "key": "card_master_10",
        "title": "Card Master",
        "desc": "Master 10 flashcards",
        "icon": "layers",
        "tone": "violet",
        "xp": 50,
    },
    {
        "key": "quiz_ace",
        "title": "Quiz Ace",
        "desc": "Score 80% or higher on a quiz",
        "icon": "award",
        "tone": "sky",
        "xp": 40,
    },
    {
        "key": "streak_3",
        "title": "3-Day Spark",
        "desc": "Reach a 3-day study streak",
        "icon": "flame",
        "tone": "amber",
        "xp": 30,
    },
    {
        "key": "streak_7",
        "title": "Week Warrior",
        "desc": "Reach a 7-day study streak",
        "icon": "shield",
        "tone": "emerald",
        "xp": 75,
    },
    {
        "key": "streak_14",
        "title": "Fortnight Focus",
        "desc": "Reach a 14-day study streak",
        "icon": "zap",
        "tone": "violet",
        "xp": 120,
    },
    {
        "key": "streak_30",
        "title": "Monthly Scholar",
        "desc": "Reach a 30-day study streak",
        "icon": "crown",
        "tone": "amber",
        "xp": 250,
    },
    {
        "key": "streak_100",
        "title": "Century Legend",
        "desc": "Reach a 100-day study streak",
        "icon": "trophy",
        "tone": "rose",
        "xp": 500,
    },
    {
        "key": "mission_sweeper",
        "title": "Mission Sweeper",
        "desc": "Complete all daily missions in a day",
        "icon": "check-circle-2",
        "tone": "sky",
        "xp": 50,
    },
]


def _ensure_user_gamification(conn: sqlite3.Connection, user_id: int) -> dict:
    """Ensure a user_gamification row exists and return it."""
    with conn:
        conn.execute(
            "INSERT OR IGNORE INTO user_gamification (user_id) VALUES (?)",
            (user_id,),
        )
    row = conn.execute(
        "SELECT user_id, total_xp, streak_freezes, last_freeze_milestone FROM user_gamification WHERE user_id = ?",
        (user_id,),
    ).fetchone()
    return dict(row)


def _compute_level_info(total_xp: int) -> dict:
    """Compute current level, next level, and XP progress from total_xp."""
    current_name, current_min = LEVELS[0]
    next_name = None
    next_min = None
    for idx, (name, threshold) in enumerate(LEVELS):
        if total_xp >= threshold:
            current_name = name
            current_min = threshold
            if idx + 1 < len(LEVELS):
                next_name, next_min = LEVELS[idx + 1]
            else:
                next_name, next_min = None, None

    if next_min is None:
        return {
            "level": current_name,
            "next_level": None,
            "xp_in_level": total_xp - current_min,
            "xp_for_next": 0,
            "progress_percent": 100,
        }

    span = max(1, next_min - current_min)
    in_level = max(0, total_xp - current_min)
    pct = min(100, round((in_level / span) * 100))
    return {
        "level": current_name,
        "next_level": next_name,
        "xp_in_level": in_level,
        "xp_for_next": span,
        "progress_percent": pct,
    }


def award_xp_event(
    conn: sqlite3.Connection,
    user_id: int,
    event_key: str,
    activity_type: str,
    xp_amount: int,
    activity_date: str,
) -> int:
    """Award XP at most once for event_key. Returns XP actually awarded (0 if duplicate)."""
    if xp_amount <= 0:
        return 0
    _ensure_user_gamification(conn, user_id)
    with conn:
        cur = conn.execute(
            """
            INSERT OR IGNORE INTO xp_events
                (user_id, event_key, activity_type, xp_amount, activity_date)
            VALUES (?, ?, ?, ?, ?)
            """,
            (user_id, event_key, activity_type, xp_amount, activity_date),
        )
        if cur.rowcount == 0:
            return 0
        conn.execute(
            """
            UPDATE user_gamification
            SET total_xp = total_xp + ?, updated_at = CURRENT_TIMESTAMP
            WHERE user_id = ?
            """,
            (xp_amount, user_id),
        )
    return xp_amount


def ensure_daily_missions(
    conn: sqlite3.Connection,
    user_id: int,
    mission_date: str,
) -> list[dict]:
    """Generate up to 3 realistic daily missions from the user's actual study library."""
    existing = conn.execute(
        """
        SELECT id, mission_key, title, target_count, current_count, xp_reward, completed_at
        FROM daily_missions
        WHERE user_id = ? AND mission_date = ?
        ORDER BY id ASC
        """,
        (user_id, mission_date),
    ).fetchall()
    if existing:
        return [dict(r) for r in existing]

    doc_count = conn.execute(
        "SELECT COUNT(*) FROM documents WHERE user_id = ?", (user_id,)
    ).fetchone()[0]
    deck_count = conn.execute(
        "SELECT COUNT(*) FROM flashcard_decks WHERE user_id = ?", (user_id,)
    ).fetchone()[0]
    rev_count = conn.execute(
        """
        SELECT COUNT(f.id)
        FROM flashcards f
        JOIN flashcard_decks d ON d.id = f.deck_id
        WHERE d.user_id = ? AND f.rating = 'revision'
        """,
        (user_id,),
    ).fetchone()[0]

    candidates = []
    if doc_count == 0 or deck_count == 0:
        candidates.append(("upload_doc", "Upload 1 study document", 1, 30))
        candidates.append(("review_cards", "Review 5 flashcards", 5, 25))
        candidates.append(("complete_quiz", "Complete 1 quiz", 1, 35))
    else:
        candidates.append(("review_cards", "Review 5 flashcards", 5, 25))
        if rev_count > 0:
            target_rev = min(3, rev_count)
            candidates.append(
                (
                    "revise_cards",
                    f"Revise {target_rev} difficult card{'s' if target_rev > 1 else ''}",
                    target_rev,
                    30,
                )
            )
        candidates.append(("complete_quiz", "Complete 1 quiz", 1, 35))
        if len(candidates) < 3:
            candidates.append(("upload_doc", "Upload 1 study document", 1, 30))

    with conn:
        for key, title, target, xp in candidates[:3]:
            conn.execute(
                """
                INSERT OR IGNORE INTO daily_missions
                    (user_id, mission_date, mission_key, title, target_count, current_count, xp_reward)
                VALUES (?, ?, ?, ?, ?, 0, ?)
                """,
                (user_id, mission_date, key, title, target, xp),
            )

    rows = conn.execute(
        """
        SELECT id, mission_key, title, target_count, current_count, xp_reward, completed_at
        FROM daily_missions
        WHERE user_id = ? AND mission_date = ?
        ORDER BY id ASC
        """,
        (user_id, mission_date),
    ).fetchall()
    return [dict(r) for r in rows]


def _advance_mission(
    conn: sqlite3.Connection,
    user_id: int,
    mission_key: str,
    mission_date: str,
    increment: int = 1,
) -> int:
    """Advance a daily mission and award its bonus XP once upon completion."""
    ensure_daily_missions(conn, user_id, mission_date)
    row = conn.execute(
        """
        SELECT id, target_count, current_count, xp_reward, completed_at
        FROM daily_missions
        WHERE user_id = ? AND mission_date = ? AND mission_key = ?
        """,
        (user_id, mission_date, mission_key),
    ).fetchone()
    if not row or row["completed_at"] is not None:
        return 0

    new_count = min(row["target_count"], row["current_count"] + increment)
    completed_now = new_count >= row["target_count"]
    with conn:
        conn.execute(
            """
            UPDATE daily_missions
            SET current_count = ?,
                completed_at = CASE WHEN ? THEN CURRENT_TIMESTAMP ELSE completed_at END
            WHERE id = ?
            """,
            (new_count, 1 if completed_now else 0, row["id"]),
        )
    if completed_now:
        return award_xp_event(
            conn,
            user_id,
            f"mission:{mission_key}:{mission_date}",
            "mission",
            row["xp_reward"],
            mission_date,
        )
    return 0


def _maybe_apply_and_reward_streak_freeze(
    conn: sqlite3.Connection,
    user_id: int,
    today_obj: date,
    streak_data: dict,
) -> None:
    """Award a Streak Freeze at 7-day multiples (max 2) or protect a single missed yesterday."""
    gam = _ensure_user_gamification(conn, user_id)
    yesterday_str = (today_obj - timedelta(days=1)).isoformat()
    day_before_str = (today_obj - timedelta(days=2)).isoformat()

    active_rows = conn.execute(
        "SELECT activity_date FROM daily_study_activity WHERE user_id = ? AND action_count > 0",
        (user_id,),
    ).fetchall()
    active_dates = {r["activity_date"] for r in active_rows}
    freeze_rows = conn.execute(
        "SELECT freeze_date FROM streak_freeze_uses WHERE user_id = ?",
        (user_id,),
    ).fetchall()
    frozen_dates = {r["freeze_date"] for r in freeze_rows}

    if (
        gam["streak_freezes"] > 0
        and yesterday_str not in active_dates
        and yesterday_str not in frozen_dates
        and day_before_str in (active_dates | frozen_dates)
    ):
        with conn:
            conn.execute(
                "INSERT OR IGNORE INTO streak_freeze_uses (user_id, freeze_date) VALUES (?, ?)",
                (user_id, yesterday_str),
            )
            conn.execute(
                "UPDATE user_gamification SET streak_freezes = MAX(0, streak_freezes - 1) WHERE user_id = ?",
                (user_id,),
            )

    current_streak = int(streak_data["streak"]["current"] or 0)
    milestone = (current_streak // 7) * 7
    if milestone >= 7 and milestone > gam["last_freeze_milestone"]:
        with conn:
            conn.execute(
                """
                UPDATE user_gamification
                SET streak_freezes = MIN(2, streak_freezes + 1),
                    last_freeze_milestone = ?
                WHERE user_id = ?
                """,
                (milestone, user_id),
            )


def evaluate_achievements(
    conn: sqlite3.Connection,
    user_id: int,
    mission_date: str,
    streak_data: dict,
) -> list[dict]:
    """Unlock any newly earned achievements from real stored progress."""
    doc_count = conn.execute(
        "SELECT COUNT(*) FROM documents WHERE user_id = ?", (user_id,)
    ).fetchone()[0]
    mastered_count = conn.execute(
        """
        SELECT COUNT(f.id)
        FROM flashcards f
        JOIN flashcard_decks d ON d.id = f.deck_id
        WHERE d.user_id = ? AND f.rating = 'known'
        """,
        (user_id,),
    ).fetchone()[0]
    best_quiz = conn.execute(
        "SELECT COALESCE(MAX(score_percent), 0) FROM quiz_scores WHERE user_id = ?",
        (user_id,),
    ).fetchone()[0]
    missions = ensure_daily_missions(conn, user_id, mission_date)
    all_missions_done = len(missions) > 0 and all(m["completed_at"] is not None for m in missions)
    longest_streak = int(streak_data["streak"]["longest"] or 0)

    earned_keys = []
    if doc_count >= 1:
        earned_keys.append("first_upload")
    if mastered_count >= 10:
        earned_keys.append("card_master_10")
    if best_quiz >= 80:
        earned_keys.append("quiz_ace")
    if longest_streak >= 3:
        earned_keys.append("streak_3")
    if longest_streak >= 7:
        earned_keys.append("streak_7")
    if longest_streak >= 14:
        earned_keys.append("streak_14")
    if longest_streak >= 30:
        earned_keys.append("streak_30")
    if longest_streak >= 100:
        earned_keys.append("streak_100")
    if all_missions_done:
        earned_keys.append("mission_sweeper")

    newly_unlocked = []
    catalog_map = {item["key"]: item for item in ACHIEVEMENTS_CATALOG}
    with conn:
        for key in earned_keys:
            cur = conn.execute(
                "INSERT OR IGNORE INTO user_achievements (user_id, achievement_key) VALUES (?, ?)",
                (user_id, key),
            )
            if cur.rowcount > 0 and key in catalog_map:
                newly_unlocked.append(catalog_map[key])

    return newly_unlocked


def process_study_gamification(
    conn: sqlite3.Connection,
    user_id: int,
    activity_type: str,
    event_key: str,
    xp_amount: int,
    mission_keys: list[str],
    local_date: Optional[str] = None,
) -> dict:
    """Record study activity, award deduplicated XP, advance missions, and evaluate badges."""
    today_obj = _resolve_local_date(local_date)
    today_str = today_obj.isoformat()

    record_study_activity(conn, user_id, activity_date=today_str)
    xp_awarded = award_xp_event(conn, user_id, event_key, activity_type, xp_amount, today_str)
    for m_key in mission_keys:
        xp_awarded += _advance_mission(conn, user_id, m_key, today_str, 1)

    streak_data = get_user_streak_and_week(conn, user_id, local_date=today_str)
    _maybe_apply_and_reward_streak_freeze(conn, user_id, today_obj, streak_data)
    streak_data = get_user_streak_and_week(conn, user_id, local_date=today_str)
    newly_unlocked = evaluate_achievements(conn, user_id, today_str, streak_data)

    return {
        "xp_awarded": xp_awarded,
        "newly_unlocked": newly_unlocked,
    }


def get_gamification_summary(
    conn: sqlite3.Connection,
    user_id: int,
    local_date: Optional[str] = None,
    streak_data: Optional[dict] = None,
) -> dict:
    """Return current XP, level, daily missions, streak freezes, and achievements."""
    today_obj = _resolve_local_date(local_date)
    today_str = today_obj.isoformat()

    if streak_data is None:
        streak_data = get_user_streak_and_week(conn, user_id, local_date=today_str)

    _maybe_apply_and_reward_streak_freeze(conn, user_id, today_obj, streak_data)
    missions = ensure_daily_missions(conn, user_id, today_str)
    evaluate_achievements(conn, user_id, today_str, streak_data)

    gam = _ensure_user_gamification(conn, user_id)
    level_info = _compute_level_info(gam["total_xp"])

    unlocked_rows = conn.execute(
        "SELECT achievement_key, unlocked_at FROM user_achievements WHERE user_id = ?",
        (user_id,),
    ).fetchall()
    unlocked_map = {r["achievement_key"]: r["unlocked_at"] for r in unlocked_rows}

    achievements = []
    for item in ACHIEVEMENTS_CATALOG:
        achievements.append(
            {
                "key": item["key"],
                "title": item["title"],
                "desc": item["desc"],
                "icon": item["icon"],
                "tone": item.get("tone", "violet"),
                "xp": item.get("xp", 25),
                "unlocked": item["key"] in unlocked_map,
                "unlocked_at": unlocked_map.get(item["key"]),
            }
        )

    return {
        "total_xp": gam["total_xp"],
        **level_info,
        "streak_freezes": gam["streak_freezes"],
        "missions": missions,
        "achievements": achievements,
    }


