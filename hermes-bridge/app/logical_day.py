"""The logical day used by the timeline, sessions, and journal.

A day runs from 03:00 to 02:59 WIB. Keep in line with
hexis-android/src/utils/logicalDay.ts.
"""

from datetime import datetime, timedelta, timezone

WIB = timezone(timedelta(hours=7))
DAY_START = timedelta(hours=3)


def logical_day_of(moment: datetime) -> str:
    """Return the logical day (YYYY-MM-DD) of a timezone-aware moment."""
    return (moment.astimezone(WIB) - DAY_START).date().isoformat()
