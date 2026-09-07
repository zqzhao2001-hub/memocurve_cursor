from pydantic import BaseModel, Field
from typing import Optional, List, Literal
from datetime import datetime
import uuid

DifficultyLevel = Literal["simple", "medium", "advanced"]
CardRating = Literal[1, 2, 3, 4]


# ─── Card schemas ─────────────────────────────────────────────────────────────

class CardBase(BaseModel):
    front: str
    back: str
    hint: Optional[str] = None
    image_uri: Optional[str] = None
    tags: List[str] = []
    level: DifficultyLevel = "simple"


class CardCreate(CardBase):
    deck_id: str


class CardReviewRequest(BaseModel):
    rating: CardRating
    time_taken_ms: int = 0


class CardReviewResponse(BaseModel):
    card_id: str
    new_interval: int
    new_ease_factor: float
    new_stability: float
    new_retention: float
    next_due_date: str
    # MemoProgressive™ stage info
    stage: int = 1
    promoted: bool = False
    demoted: bool = False
    stage_name: str = "识别"


class CardOut(CardBase):
    id: str
    deck_id: str
    # Stage-specific fronts
    front_s2: Optional[str] = None
    front_s3: Optional[str] = None
    # MemoProgressive™ fields
    stage: int = 1
    consec_good: int = 0
    # AI-generated content
    distractors: Optional[List[str]] = None
    ai_generated: bool = False
    question_type: str = "single"          # "single" | "multi" | "judge"
    correct_answers: Optional[List[str]] = None
    # SRS fields
    interval: int
    ease_factor: float
    repetitions: int
    due_date: str
    last_review_date: Optional[str]
    stability: float
    retention: float
    created_at: str
    updated_at: str

    class Config:
        from_attributes = True


# ─── Deck schemas ─────────────────────────────────────────────────────────────

class StageStats(BaseModel):
    """Per-stage stats shown in deck detail."""
    card_count: int = 0
    due_count: int = 0
    mastered: int = 0      # percentage 0-100


class DeckCreate(BaseModel):
    title: str
    description: str = ""
    subject: str
    level: DifficultyLevel = "simple"
    cover_emoji: str = "📚"
    color: str = "#007AFF"
    tags: List[str] = []


class DeckOut(DeckCreate):
    id: str
    enabled_stages: List[int] = [1, 2]
    card_count: int
    due_count: int
    mastered: int
    streak: int
    last_studied: Optional[str]
    created_at: str
    deleted_at: Optional[str] = None
    stage_stats: dict = {}   # {1: StageStats, 2: StageStats, 3: StageStats}

    class Config:
        from_attributes = True


class UpdateStagesRequest(BaseModel):
    enabled_stages: List[int]   # e.g. [1, 2] or [1, 2, 3]

# Keep for backward compat
class SwitchLevelRequest(BaseModel):
    to_level: DifficultyLevel


# ─── Upload schemas ───────────────────────────────────────────────────────────

class UploadResponse(BaseModel):
    source_id: str
    deck_id: str
    card_count: int
    status: Literal["parsing", "done", "error"]
    message: str = ""


class ParseStatusResponse(BaseModel):
    source_id: str
    status: Literal["pending", "parsing", "done", "error"]
    card_count: int
    parsed_at: Optional[str]
    progress: int = 0          # 0-100 percentage
    phase: str = "准备中"      # human-readable phase label


# ─── Study session schemas ────────────────────────────────────────────────────

class StudySessionStart(BaseModel):
    deck_id: Optional[str] = None
    deck_ids: Optional[List[str]] = None
    level: DifficultyLevel = "simple"    # kept for session logging only; cards filtered by stage
    mode: Literal["srs", "cram", "new", "review"] = "srs"
    max_cards: int = 20


class StudySessionOut(BaseModel):
    session_id: str
    cards: List[CardOut]
    total_due: int


class SessionComplete(BaseModel):
    session_id: str
    cards_reviewed: int
    cards_correct: int
    total_time_seconds: int


# ─── Stats schemas ────────────────────────────────────────────────────────────

class DailyStats(BaseModel):
    date: str
    cards_reviewed: int
    accuracy: float
    study_time: int   # minutes
    streak: int


class OverallStats(BaseModel):
    total_cards: int
    mastered_cards: int
    total_decks: int
    current_streak: int
    longest_streak: int
    total_study_time: int  # minutes
    avg_retention: float
    weekly_data: List[DailyStats]
    heatmap_data: List[dict]
