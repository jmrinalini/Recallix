import json
import sqlite3
from typing import Optional
from app.db import get_user_activity_heatmap, get_user_streak_and_week


def analytics(conn: sqlite3.Connection, user_id: int) -> dict:
    # Count cards per topic and rating
    rows = conn.execute("""
        SELECT f.topic, f.rating, COUNT(*)
        FROM flashcards f
        JOIN flashcard_decks d ON d.id = f.deck_id
        WHERE d.user_id = ?
        GROUP BY f.topic, f.rating""", (user_id,)).fetchall()

    topics = {}
    for topic, rating, count in rows:
        t = topics.setdefault(topic, {"topic": topic, "total": 0,
                                      "known": 0, "revision": 0})
        t["total"] += count
        if rating in ("known", "revision"):
            t[rating] += count

    topic_list = []
    for t in topics.values():
        rated = t["known"] + t["revision"]
        t["mastery"] = round(100 * t["known"] / rated) if rated else None
        topic_list.append(t)

    # Weak: needs revision at least as often as it is known
    weak = [t["topic"] for t in topic_list
            if t["revision"] and t["revision"] >= t["known"]]
    mastered = [t["topic"] for t in topic_list if t["known"] == t["total"]]

    decks = conn.execute("SELECT COUNT(*) FROM flashcard_decks WHERE user_id = ?",
                         (user_id,)).fetchone()[0]

    # Quiz history, newest first
    percents = [r[0] for r in conn.execute("""
        SELECT score_percent FROM quiz_scores WHERE user_id = ?
        ORDER BY created_at DESC, id DESC""", (user_id,))]
    quiz = {
        "attempts": len(percents),
        "average": round(sum(percents) / len(percents)) if percents else 0,
        "best": round(max(percents)) if percents else 0,
        "recent": [round(p) for p in reversed(percents[:10])],  # oldest to newest
    }

    streak_and_week = get_user_streak_and_week(conn, user_id)
    heatmap = get_user_activity_heatmap(conn, user_id, weeks=12)

    known = sum(t["known"] for t in topic_list)
    revision = sum(t["revision"] for t in topic_list)
    total = sum(t["total"] for t in topic_list)
    return {
        "decks": decks,
        "cards": {"total": total, "known": known, "revision": revision,
                  "unrated": total - known - revision},
        "quiz": quiz,
        "topics": topic_list,
        "weak_topics": weak,
        "mastered_topics": mastered,
        "week": streak_and_week["week"],
        "streak": streak_and_week["streak"],
        "heatmap": heatmap,
    }


def revision(conn: sqlite3.Connection, user_id: int, local_date: Optional[str] = None) -> dict:
    from app.db import _resolve_local_date

    today_str = _resolve_local_date(local_date).isoformat()
    cards = [
        {
            "id": r[0],
            "question": r[1],
            "answer": r[2],
            "topic": r[3],
            "difficulty": r[4],
            "deck": r[5],
            "sr_interval_days": r[6],
            "sr_repetitions": r[7],
            "next_review_date": r[8],
            "rating": r[9],
            "is_due": True,
        }
        for r in conn.execute(
            """
            SELECT f.id, f.question, f.answer, f.topic, f.difficulty, d.title,
                   f.sr_interval_days, f.sr_repetitions, f.next_review_date, f.rating
            FROM flashcards f
            JOIN flashcard_decks d ON d.id = f.deck_id
            WHERE d.user_id = ?
              AND (
                f.rating = 'revision'
                OR (f.next_review_date IS NOT NULL AND f.next_review_date <= ?)
              )
            ORDER BY
                CASE WHEN f.next_review_date IS NOT NULL AND f.next_review_date <= ? THEN 0 ELSE 1 END,
                f.next_review_date ASC,
                f.updated_at DESC
            """,
            (user_id, today_str, today_str),
        )
    ]

    upcoming_count = conn.execute(
        """
        SELECT COUNT(f.id)
        FROM flashcards f
        JOIN flashcard_decks d ON d.id = f.deck_id
        WHERE d.user_id = ?
          AND f.next_review_date IS NOT NULL
          AND f.next_review_date > ?
        """,
        (user_id, today_str),
    ).fetchone()[0]

    # Wrong quiz answers from the last 5 quizzes, without repeats
    wrong, seen = [], set()
    for (raw,) in conn.execute("""
        SELECT wrong_questions_json FROM quiz_scores WHERE user_id = ?
        ORDER BY created_at DESC, id DESC LIMIT 5""", (user_id,)):
        try:
            items = json.loads(raw)
        except ValueError:
            continue
        for item in items:
            question = item.get("question", "")
            if question and question not in seen:
                seen.add(question)
                wrong.append({"question": question,
                              "your_answer": item.get("selected_answer", ""),
                              "correct_answer": item.get("correct_answer", "")})
    return {"cards": cards, "wrong_questions": wrong, "upcoming_count": upcoming_count}