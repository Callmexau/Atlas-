from pydantic import BaseModel, Field

from ..ai_router import AIProviderError, ai_router
from ..sentinel import OperationCategory, sentinel
from .identity import identity_system_prompt


class StrategyRequest(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    situation: str = Field(min_length=1, max_length=12000)
    objective: str = Field(min_length=1, max_length=3000)
    horizon: str = "court terme"
    provider: str | None = None


async def analyze_strategy(payload: StrategyRequest) -> str:
    sentinel.authorize_or_raise(
        OperationCategory.MODEL,
        actor="core",
    )
    prompt = (
        "Tu es ATLAS Strategy. Produis une analyse structurée en distinguant explicitement "
        "FAITS, HYPOTHÈSES, SCÉNARIOS, RISQUES, INCERTITUDES et RECOMMANDATION. "
        "Ne présente aucune projection comme certaine. Construis un arbre de décision "
        "synthétique avec au moins trois scénarios, leurs facteurs déterminants et leurs probabilités "
        "estimées qualitatives. \n\n"
        f"Titre: {payload.title}\n"
        f"Situation: {payload.situation}\n"
        f"Objectif: {payload.objective}\n"
        f"Horizon: {payload.horizon}"
    )
    answer, _, _ = await ai_router.generate(
        [{"role": "system", "content": (
           f"{identity_system_prompt()}\n\nAnalyse stratégique rigoureuse et prudente."
        )},
         {"role": "user", "content": prompt}],
        payload.provider,
    )
    return answer
