import asyncio

from ..sentinel import OperationCategory, sentinel


class RecoveryManager:
    def __init__(self) -> None:
        self._operations: dict[str, asyncio.Task] = {}
        self._pending_cancellations: dict[str, float] = {}
        self._completed_operations: dict[str, float] = {}

    def _prune_pending(self) -> None:
        now = asyncio.get_running_loop().time()
        self._pending_cancellations = {
            key: expires_at
            for key, expires_at in self._pending_cancellations.items()
            if expires_at > now
        }
        self._completed_operations = {
            key: expires_at
            for key, expires_at in self._completed_operations.items()
            if expires_at > now
        }

    def register(
        self,
        operation_id: str,
        task: asyncio.Task,
        category: OperationCategory = OperationCategory.MODEL,
    ) -> bool:
        def cancel_registered_task() -> None:
            if not task.done():
                task.cancel()

        decision = sentinel.register_operation(
            operation_id,
            category,
            actor="core",
            cancel_callback=cancel_registered_task,
        )
        if not decision.allowed:
            return False

        def register_if_allowed() -> bool:
            self._prune_pending()
            if (
                operation_id in self._pending_cancellations
                or operation_id in self._completed_operations
            ):
                self._pending_cancellations.pop(operation_id, None)
                sentinel.unregister_operation(operation_id)
                return False
            if operation_id in self._operations:
                sentinel.unregister_operation(operation_id)
                return False
            self._operations[operation_id] = task
            return True

        if not register_if_allowed():
            sentinel.unregister_operation(operation_id)
            return False
        return True

    async def cancel(self, operation_id: str) -> str:
        self._prune_pending()
        task = self._operations.get(operation_id)
        if task is None:
            if operation_id in self._completed_operations:
                return "inactive"
            self._pending_cancellations[operation_id] = (
                asyncio.get_running_loop().time() + 120
            )
            return "queued"
        if task.done():
            return "inactive"
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)
        return "cancelled"

    async def cancel_all(self, timeout: float = 5.0) -> dict[str, int]:
        operations = list(self._operations.items())
        tasks = [task for _, task in operations if not task.done()]
        for task in tasks:
            task.cancel()
        if tasks:
            _, pending = await asyncio.wait(tasks, timeout=timeout)
        else:
            pending = set()
        completed = [task for task in tasks if task.done()]
        return {
            "requested": len(tasks),
            "cancelled": sum(task.cancelled() for task in completed),
            "failed": sum(
                not task.cancelled() and task.exception() is not None
                for task in completed
            ),
            "pending": len(pending),
        }

    def unregister(self, operation_id: str, task: asyncio.Task) -> None:
        if self._operations.get(operation_id) is task:
            self._operations.pop(operation_id)
            self._completed_operations[operation_id] = (
                asyncio.get_running_loop().time() + 120
            )
        sentinel.unregister_operation(operation_id)


recovery_manager = RecoveryManager()
