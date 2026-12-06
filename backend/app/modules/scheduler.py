import asyncio
import logging
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import or_, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker

from ..models import PlannerTask, UserNotification, WeatherAlert
from ..sentinel import OperationDenied
from .weather import WeatherService, WeatherServiceError

logger = logging.getLogger(__name__)


def _next_occurrence(
    scheduled_at: datetime,
    timezone_name: str,
    recurrence: str,
    now: datetime,
) -> datetime:
    zone = ZoneInfo(timezone_name)
    local_time = scheduled_at.replace(tzinfo=timezone.utc).astimezone(zone)
    increment = timedelta(days=1 if recurrence == "daily" else 7)
    while local_time.astimezone(timezone.utc) <= now:
        local_time += increment
    return local_time.astimezone(timezone.utc).replace(tzinfo=None)


def process_due_tasks(session_factory: sessionmaker) -> int:
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    created = 0
    with session_factory.begin() as db:
        tasks = db.execute(
            select(PlannerTask)
            .where(
                PlannerTask.completed.is_(False),
                PlannerTask.reminder_sent.is_(False),
                or_(
                    PlannerTask.reminder_at <= now,
                    (PlannerTask.reminder_at.is_(None)) & (PlannerTask.due_at <= now),
                ),
            )
            .order_by(PlannerTask.reminder_at, PlannerTask.due_at)
            .limit(100)
        ).scalars().all()
        for task in tasks:
            scheduled_at = task.reminder_at or task.due_at
            if scheduled_at is None:
                continue
            updated = db.execute(
                update(PlannerTask)
                .where(
                    PlannerTask.id == task.id,
                    PlannerTask.reminder_sent.is_(False),
                    PlannerTask.completed.is_(False),
                )
                .values(reminder_sent=True)
            )
            if updated.rowcount != 1:
                continue
            db.add(
                UserNotification(
                    kind="task_reminder",
                    title=task.title,
                    body=task.description or "Échéance ou rappel arrivé à son terme.",
                    severity="normal",
                    dedupe_key=(
                        f"task:{task.id}:{scheduled_at.isoformat()}:"
                        f"{task.updated_at.isoformat()}"
                    ),
                )
            )
            created += 1
            if task.recurrence:
                next_at = _next_occurrence(
                    scheduled_at,
                    task.timezone,
                    task.recurrence,
                    datetime.now(timezone.utc),
                )
                if task.reminder_at is not None:
                    task.reminder_at = next_at
                if task.due_at is not None:
                    task.due_at = _next_occurrence(
                        task.due_at,
                        task.timezone,
                        task.recurrence,
                        datetime.now(timezone.utc),
                    )
                task.reminder_sent = False
    return created


async def run_reminder_scheduler(
    stop_event: asyncio.Event,
    session_factory: sessionmaker,
    interval_seconds: int,
    weather_service: WeatherService,
) -> None:
    while not stop_event.is_set():
        try:
            process_due_tasks(session_factory)
            await process_due_weather_alerts(session_factory, weather_service)
        except SQLAlchemyError:
            logger.exception("Persistent reminder processing failed.")
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval_seconds)
        except TimeoutError:
            continue


async def process_due_weather_alerts(
    session_factory: sessionmaker,
    weather_service: WeatherService,
) -> int:
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    cutoff = now - timedelta(minutes=15)
    due_alerts: list[tuple[str, str, int, float]] = []
    with session_factory.begin() as db:
        alerts = db.execute(
            select(WeatherAlert)
            .where(
                WeatherAlert.active.is_(True),
                or_(
                    WeatherAlert.last_checked_at.is_(None),
                    WeatherAlert.last_checked_at <= cutoff,
                ),
            )
            .order_by(WeatherAlert.created_at)
            .limit(10)
        ).scalars().all()
        for alert in alerts:
            claimed = db.execute(
                update(WeatherAlert)
                .where(
                    WeatherAlert.id == alert.id,
                    WeatherAlert.active.is_(True),
                    or_(
                        WeatherAlert.last_checked_at.is_(None),
                        WeatherAlert.last_checked_at <= cutoff,
                    ),
                )
                .values(last_checked_at=now)
            )
            if claimed.rowcount == 1:
                due_alerts.append(
                    (
                        alert.id,
                        alert.city,
                        alert.min_probability,
                        alert.min_precipitation_mm,
                    )
                )

    notifications_created = 0
    for alert_id, city, probability_threshold, precipitation_threshold in due_alerts:
        try:
            result = await weather_service.forecast(city)
        except OperationDenied:
            logger.info("Weather alert %s paused by Sentinel.", alert_id)
            continue
        except WeatherServiceError:
            logger.exception("Weather alert %s could not be checked.", alert_id)
            continue
        hourly = result.get("forecast", {}).get("hourly", {})
        probabilities = hourly.get("precipitation_probability", [])
        precipitation = hourly.get("precipitation", [])
        if not isinstance(probabilities, list) or not isinstance(precipitation, list):
            continue
        severe_rain = any(
            isinstance(probability, (int, float))
            and isinstance(amount, (int, float))
            and probability >= probability_threshold
            and amount >= precipitation_threshold
            for probability, amount in list(zip(probabilities, precipitation))[:24]
        )
        if not severe_rain:
            continue
        checked_at = datetime.now(timezone.utc).replace(tzinfo=None)
        dedupe_key = f"weather-alert:{alert_id}:{checked_at.date().isoformat()}"
        with session_factory.begin() as db:
            alert = db.get(WeatherAlert, alert_id)
            if (
                alert is None
                or not alert.active
                or (
                    alert.last_notified_at is not None
                    and alert.last_notified_at.date() == checked_at.date()
                )
            ):
                continue
            existing = db.execute(
                select(UserNotification.id).where(
                    UserNotification.dedupe_key == dedupe_key
                )
            ).scalar_one_or_none()
            if existing is not None:
                continue
            db.add(
                UserNotification(
                    kind="weather_alert",
                    title=f"Risque de fortes pluies — {city}",
                    body="Des précipitations importantes sont prévues dans les prochaines 24 heures.",
                    severity="warning",
                    dedupe_key=dedupe_key,
                )
            )
            alert.last_notified_at = checked_at
            notifications_created += 1
    return notifications_created
