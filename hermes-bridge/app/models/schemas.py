"""Pydantic request and response schemas for the Hermes Bridge API."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

BlockType = Literal["LOCK_IN", "DEEP_LAB", "LIFE"]
SessionState = Literal[
    "PLANNED",
    "RUNNING_FOCUS",
    "RUNNING_BREAK",
    "IDLE",
    "COMPLETED",
    "INTERRUPTED",
]
EventType = Literal[
    "BLOCK_CREATED",
    "BLOCK_UPDATED",
    "BLOCK_DELETED",
    "TIMER_STARTED",
    "TIMER_FOCUS_END",
    "TIMER_BREAK_END",
    "TIMER_COMPLETED",
    "TIMER_INTERRUPTED",
]


class EventIn(BaseModel):
    event_id: str = Field(..., min_length=1)
    event_type: str = Field(..., min_length=1)
    timestamp_ms: int
    payload: dict[str, Any] = Field(default_factory=dict)


class EventBatchIn(BaseModel):
    events: list[EventIn] = Field(default_factory=list)


class EventResultOut(BaseModel):
    event_id: str
    event_type: str
    duplicate: bool = False
    processed: bool = True


class SessionCreateIn(BaseModel):
    id: str = Field(..., min_length=1)
    block_id: str = Field(..., min_length=1)
    task_title: str = Field(..., min_length=1)
    block_type: BlockType = "LOCK_IN"
    logical_day: str = Field(..., min_length=10, max_length=10)
    slot_index: int = Field(..., ge=0, le=47)
    planned_duration_ms: int = Field(..., gt=0)
    state: SessionState = "PLANNED"
    actual_start_ms: int | None = None
    actual_end_ms: int | None = None
    actual_break_end_ms: int | None = None


class SessionStateUpdateIn(BaseModel):
    state: SessionState
    actual_start_ms: int | None = None
    actual_end_ms: int | None = None
    actual_break_end_ms: int | None = None


class HealthOut(BaseModel):
    status: str = "ok"
    version: str = "1.0.0"
    ollama_connected: bool = False
    telegram_connected: bool = False
    whisper_ready: bool = False


class AgentCheckinAnswerIn(BaseModel):
    """Request schema for answering a check-in through Hexis Agent."""

    answer: str = Field(..., min_length=1, max_length=20000)


class AgentJournalCreateIn(BaseModel):
    """Request schema for creating a journal entry through Hexis Agent."""

    content: str = Field(..., min_length=1, max_length=20000)
    occurred_at_ms: int = Field(..., gt=0)
    # Derived from occurred_at_ms. When given, it must match.
    logical_day: str | None = Field(default=None, min_length=10, max_length=10)
    summary: str | None = Field(default=None, max_length=2000)
    tags: list[str] = Field(default_factory=list)
    related_session_id: str | None = Field(default=None, max_length=128)

