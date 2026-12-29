import json
from typing import List
from dotenv import load_dotenv
from google import genai
from pydantic import BaseModel, Field

load_dotenv()  # reads GEMINI_API_KEY from .env

# Lighter model first for speed, second is backup
QUIZ_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"]


# The shape we want back from the AI
class MCQ(BaseModel):
    question: str
    options: List[str] = Field(min_length=4, max_length=4)
    answer_index: int = Field(ge=0, le=3)
    explanation: str = ""


class Quiz(BaseModel):
    questions: List[MCQ]


def generate_quiz(cards: list) -> list:
    prompt = (
        "Turn each flashcard into one multiple-choice question with 4 "
        "different options, only one correct answer, and a brief 1-2 sentence "
        "explanation of why the correct option is right. Wrong options "
        "must be plausible.\n" + json.dumps(cards[:10])
    )

    client = genai.Client()
    last_error = None

    for model in QUIZ_MODELS:
        try:
            print(f"Trying {model}...")
            result = client.interactions.create(
                model=model,
                input=prompt,
                response_format={
                    "type": "text",
                    "mime_type": "application/json",
                    "schema": Quiz.model_json_schema(),
                },
            )
            quiz = Quiz.model_validate_json(result.output_text)
            # Keep only questions whose 4 options are all different
            questions = [
                q.model_dump() for q in quiz.questions
                if len(set(q.options)) == 4
            ]
            if not questions:
                raise ValueError("No valid questions returned")
            print(f"{model} succeeded")
            return questions
        except Exception as error:
            print(f"{model} failed:", error)
            last_error = error

    raise last_error  # both models failed