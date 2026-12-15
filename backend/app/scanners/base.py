from abc import ABC, abstractmethod
from pathlib import Path

from backend.app.models.finding import FindingCreate


class ScannerAdapter(ABC):
    name: str = "base"

    @abstractmethod
    async def is_available(self) -> bool:
        pass

    @abstractmethod
    async def scan(self, repo_path: Path) -> list[FindingCreate]:
        pass
