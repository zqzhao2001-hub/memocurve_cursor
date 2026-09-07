"""
SQLAlchemy ORM models and database engine setup.
Uses SQLite for development, PostgreSQL for production.
"""
import os
from datetime import datetime
import uuid

from sqlalchemy import (
    create_engine, Column, String, Integer, Float, Boolean,
    DateTime, ForeignKey, Text, JSON, Index,
)
from sqlalchemy.orm import DeclarativeBase, relationship, Session
from sqlalchemy.pool import StaticPool

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./memocurve.db")

# SQLite-specific connection args for async compatibility
connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}

engine = create_engine(
    DATABASE_URL,
    connect_args=connect_args,
    poolclass=StaticPool if DATABASE_URL.startswith("sqlite") else None,
    echo=os.getenv("SQL_ECHO", "false").lower() == "true",
)


class Base(DeclarativeBase):
    pass


def get_db():
    """FastAPI dependency — yields a DB session."""
    with Session(engine) as session:
        yield session


def _migrate():
    """Apply lightweight schema migrations for new columns on existing databases."""
    from sqlalchemy import inspect, text
    inspector = inspect(engine)
    tables = inspector.get_table_names()

    if "cards" in tables:
        existing = {c["name"] for c in inspector.get_columns("cards")}
        with engine.connect() as conn:
            for col, ddl in [
                ("hint",          "ALTER TABLE cards ADD COLUMN hint TEXT"),
                ("topic_key",     "ALTER TABLE cards ADD COLUMN topic_key TEXT"),
                ("stage",         "ALTER TABLE cards ADD COLUMN stage INTEGER DEFAULT 1"),
                ("consec_good",   "ALTER TABLE cards ADD COLUMN consec_good INTEGER DEFAULT 0"),
                ("consec_fail",   "ALTER TABLE cards ADD COLUMN consec_fail INTEGER DEFAULT 0"),
                ("front_s2",      "ALTER TABLE cards ADD COLUMN front_s2 TEXT"),
                ("front_s3",      "ALTER TABLE cards ADD COLUMN front_s3 TEXT"),
                ("distractors",     "ALTER TABLE cards ADD COLUMN distractors TEXT"),
                ("ai_generated",   "ALTER TABLE cards ADD COLUMN ai_generated INTEGER DEFAULT 0"),
                ("question_type",  "ALTER TABLE cards ADD COLUMN question_type TEXT DEFAULT 'single'"),
                ("correct_answers","ALTER TABLE cards ADD COLUMN correct_answers TEXT"),
            ]:
                if col not in existing:
                    conn.execute(text(ddl))
            conn.commit()

    if "decks" in tables:
        existing = {c["name"] for c in inspector.get_columns("decks")}
        with engine.connect() as conn:
            for col, ddl in [
                ("current_level",   "ALTER TABLE decks ADD COLUMN current_level TEXT DEFAULT 'simple'"),
                ("enabled_stages",  "ALTER TABLE decks ADD COLUMN enabled_stages TEXT DEFAULT '[1,2]'"),
                ("deleted_at",      "ALTER TABLE decks ADD COLUMN deleted_at DATETIME"),
            ]:
                if col not in existing:
                    conn.execute(text(ddl))
            conn.commit()


def create_tables():
    Base.metadata.create_all(bind=engine)
    _migrate()


# ─── ORM Models ───────────────────────────────────────────────────────────────

class DeckModel(Base):
    __tablename__ = "decks"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    title = Column(String, nullable=False)
    description = Column(Text, default="")
    subject = Column(String, nullable=False)
    level = Column(String, default="medium")           # legacy
    current_level = Column(String, default="simple")   # legacy
    enabled_stages = Column(String, default="[1,2]")   # JSON list e.g. "[1,2,3]"
    cover_emoji = Column(String, default="📚")
    color = Column(String, default="#007AFF")
    tags = Column(JSON, default=list)

    # Computed fields (updated on each review session)
    card_count = Column(Integer, default=0)
    due_count = Column(Integer, default=0)
    mastered = Column(Integer, default=0)       # percentage 0-100
    streak = Column(Integer, default=0)
    last_studied = Column(DateTime, nullable=True)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    deleted_at = Column(DateTime, nullable=True)  # soft-delete → recycle bin

    cards = relationship("CardModel", back_populates="deck", cascade="all, delete-orphan")


class CardModel(Base):
    __tablename__ = "cards"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    deck_id = Column(String, ForeignKey("decks.id", ondelete="CASCADE"), nullable=False)
    front = Column(Text, nullable=False)       # stage-1 front (recognition)
    front_s2 = Column(Text, nullable=True)     # stage-2 front (cloze)
    front_s3 = Column(Text, nullable=True)     # stage-3 front (feynman)
    back = Column(Text, nullable=False)
    hint = Column(Text, nullable=True)
    image_uri = Column(String, nullable=True)
    tags = Column(JSON, default=list)
    level = Column(String, default="simple")   # legacy, kept for compat
    topic_key = Column(String, nullable=True)

    # MemoProgressive™ stage tracking
    stage = Column(Integer, default=1)         # current stage: 1=recognition 2=cloze 3=feynman
    consec_good = Column(Integer, default=0)
    consec_fail = Column(Integer, default=0)

    # AI-generated content
    distractors     = Column(Text, nullable=True)   # JSON list of wrong-answer strings
    ai_generated    = Column(Boolean, default=False)
    question_type   = Column(Text, default="single")  # "single" | "multi" | "judge"
    correct_answers = Column(Text, nullable=True)     # JSON list of correct answer strings

    # SRS state
    interval = Column(Integer, default=1)
    ease_factor = Column(Float, default=2.5)
    repetitions = Column(Integer, default=0)
    due_date = Column(DateTime, nullable=False, default=datetime.utcnow)
    last_review_date = Column(DateTime, nullable=True)

    # Ebbinghaus fields
    stability = Column(Float, default=1.8)
    retention = Column(Float, default=0.0)

    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    deck = relationship("DeckModel", back_populates="cards")
    reviews = relationship("ReviewModel", back_populates="card", cascade="all, delete-orphan")

    __table_args__ = (
        Index("ix_cards_deck_due", "deck_id", "due_date"),
        Index("ix_cards_deck_stage", "deck_id", "stage"),
    )


class ReviewModel(Base):
    """Individual card review event log."""
    __tablename__ = "reviews"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    card_id = Column(String, ForeignKey("cards.id", ondelete="CASCADE"), nullable=False)
    session_id = Column(String, ForeignKey("sessions.id", ondelete="SET NULL"), nullable=True)

    rating = Column(Integer, nullable=False)        # 1-4
    time_taken_ms = Column(Integer, default=0)
    interval_before = Column(Integer, default=1)
    interval_after = Column(Integer, default=1)
    ef_before = Column(Float, default=2.5)
    ef_after = Column(Float, default=2.5)
    stability_after = Column(Float, default=1.8)
    retention_at_review = Column(Float, default=0.0)

    reviewed_at = Column(DateTime, default=datetime.utcnow)

    card = relationship("CardModel", back_populates="reviews")
    session = relationship("StudySessionModel", back_populates="reviews")


class StudySessionModel(Base):
    __tablename__ = "sessions"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    deck_id = Column(String, ForeignKey("decks.id", ondelete="SET NULL"), nullable=True)
    level = Column(String, default="medium")
    mode = Column(String, default="srs")          # srs | cram | new | review

    started_at = Column(DateTime, default=datetime.utcnow)
    completed_at = Column(DateTime, nullable=True)
    cards_reviewed = Column(Integer, default=0)
    cards_correct = Column(Integer, default=0)
    total_time_seconds = Column(Integer, default=0)

    reviews = relationship("ReviewModel", back_populates="session")


class UploadSourceModel(Base):
    __tablename__ = "upload_sources"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    deck_id = Column(String, ForeignKey("decks.id", ondelete="SET NULL"), nullable=True)
    name = Column(String, nullable=False)
    file_type = Column(String, nullable=False)    # pdf | docx | txt | image
    file_path = Column(String, nullable=False)
    file_size = Column(Integer, default=0)
    card_count = Column(Integer, default=0)

    status = Column(String, default="pending")    # pending | parsing | done | error
    error_message = Column(Text, nullable=True)

    uploaded_at = Column(DateTime, default=datetime.utcnow)
    parsed_at = Column(DateTime, nullable=True)


class UserStatsModel(Base):
    """Aggregated daily stats for the progress screen."""
    __tablename__ = "user_stats"

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    date = Column(String, nullable=False, unique=True)   # YYYY-MM-DD
    cards_reviewed = Column(Integer, default=0)
    cards_correct = Column(Integer, default=0)
    study_time_minutes = Column(Integer, default=0)
    streak = Column(Integer, default=0)
    avg_retention = Column(Float, default=0.0)

    created_at = Column(DateTime, default=datetime.utcnow)
