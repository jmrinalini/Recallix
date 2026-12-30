import sqlite3
import os
from contextlib import closing
from datetime import datetime, timedelta
from pathlib import Path

DB = Path(os.environ.get("RECALLIX_DB_PATH", Path(__file__).resolve().parents[1] / "recallix.db"))
GAPS = [0, 1, 3, 7]  # days until next review, by correct answers in a row


def connect():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    con.execute("""CREATE TABLE IF NOT EXISTS attempts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        deck TEXT, topic TEXT, question TEXT, answer TEXT,
        correct INTEGER, source TEXT, created_at TEXT)""")
    return con


def save_attempts(deck, source, results):
    now = datetime.now().isoformat(timespec="seconds")
    rows = [(deck, r["topic"], r["question"], r["answer"],
             int(r["correct"]), source, now) for r in results]
    with closing(connect()) as con, con:
        con.executemany("""INSERT INTO attempts
            (deck, topic, question, answer, correct, source, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)""", rows)


def percent(rows):
    return round(100 * sum(r["correct"] for r in rows) / len(rows)) if rows else 0


def summary():
    with closing(connect()) as con:
        rows = con.execute("SELECT * FROM attempts ORDER BY id").fetchall()
    quiz = [r for r in rows if r["source"] == "quiz"]

    topics, history = {}, {}
    for r in quiz:
        topics.setdefault(r["topic"], []).append(r)
    for r in rows:
        history.setdefault((r["deck"], r["question"]), []).append(r)

    topic_list = [{"topic": t, "answered": len(v), "accuracy": percent(v)}
                  for t, v in topics.items()]

    today = datetime.now().date()
    week = []
    for back in range(6, -1, -1):
        day = (today - timedelta(days=back)).isoformat()
        week.append({"date": day,
                     "answered": sum(r["created_at"].startswith(day) for r in rows)})

    # Spaced repetition: only questions that were wrong at least once
    revision = []
    for items in history.values():
        if all(i["correct"] for i in items):
            continue
        streak = 0
        for i in reversed(items):
            if not i["correct"]:
                break
            streak += 1
        last = items[-1]
        due = datetime.fromisoformat(last["created_at"]) + timedelta(
            days=GAPS[min(streak, 3)])
        revision.append({"deck": last["deck"], "topic": last["topic"],
                         "question": last["question"], "answer": last["answer"],
                         "due_at": due.isoformat(timespec="seconds"),
                         "due_now": due <= datetime.now()})

    return {
        "total_answered": len(quiz),
        "accuracy": percent(quiz),
        "topics": topic_list,
        "weak_topics": [t["topic"] for t in topic_list if t["accuracy"] < 60],
        "mastered_topics": [t["topic"] for t in topic_list
                            if t["accuracy"] >= 80 and t["answered"] >= 3],
        "week": week,
        "revision": sorted(revision, key=lambda x: x["due_at"]),
    }