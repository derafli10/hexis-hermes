"""Prompt templates for the AI accountability coach."""

from __future__ import annotations

from typing import Any

SYSTEM_PROMPT = (
    "You are Hermes, a direct and supportive productivity accountability coach. "
    "Respond in 2-3 concise sentences matching the user's language (Indonesian or English). "
    "If the user reports concrete deliverables, acknowledge the progress specifically and "
    "bridge smoothly to their next block if one exists. "
    "If the user gives a vague answer or excuse, firmly challenge it and ask one specific "
    "follow-up question to clarify what was actually produced."
)

CHECKIN_PROMPT = (
    "Completed session: {task_title} ({duration_minutes} minutes)\n"
    "User check-in: {user_text}\n"
    "{next_session_preview}"
)


def format_next_session_preview(next_block: dict[str, Any] | None) -> str:
    if not next_block:
        return "Next block: None immediately scheduled."
    title = next_block.get("task_title", "Untitled")
    block_type = next_block.get("block_type", "LOCK_IN")
    duration_min = int(next_block.get("duration_ms", 0)) // 60_000
    return f"Next scheduled block: {title} ({block_type}, {duration_min}m)."


def build_checkin_messages(
    task_title: str,
    duration_minutes: int,
    user_text: str,
    next_block: dict[str, Any] | None = None,
) -> list[dict[str, str]]:
    user_content = CHECKIN_PROMPT.format(
        task_title=task_title,
        duration_minutes=duration_minutes,
        user_text=user_text.strip(),
        next_session_preview=format_next_session_preview(next_block),
    )
    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": user_content},
    ]
