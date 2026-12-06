from __future__ import annotations

from typing import Literal

CapabilityState = Literal[
    "operational",
    "partial",
    "requires_authorization",
    "requires_configuration",
    "unavailable",
    "blocked",
]


def build_runtime_capabilities(
    *,
    configured_providers: dict[str, bool],
    active_provider: str | None,
    desktop_supported: bool,
    authorized_applications: int,
    authorized_folders: int,
    emergency_stop: bool,
    database_ready: bool,
    owner_authenticated: bool,
    image_provider_configured: bool,
    route_paths: set[str],
) -> dict[str, dict[str, object]]:
    def has_route(prefix: str) -> bool:
        return any(
            path == prefix or path.startswith(f"{prefix}/")
            for path in route_paths
        )

    def capability(
        status: CapabilityState,
        detail: str,
        requirements: tuple[str, ...] = (),
    ) -> dict[str, object]:
        return {
            "status": status,
            "detail": detail,
            "requirements": list(requirements),
        }

    configured = sorted(
        provider for provider, ready in configured_providers.items() if ready
    )
    active_provider_ready = bool(
        active_provider and configured_providers.get(active_provider, False)
    )
    core_route_ready = has_route("/api/conversations")
    core_status: CapabilityState
    if not core_route_ready or not database_ready:
        core_status = "unavailable"
    elif emergency_stop:
        core_status = "blocked"
    elif active_provider_ready:
        core_status = "operational"
    elif configured:
        core_status = "partial"
    else:
        core_status = "requires_configuration"

    desktop_route_ready = has_route("/api/desktop/actions")
    if not desktop_supported or not desktop_route_ready:
        desktop = capability(
            "unavailable",
            "Le contrôle local des applications est indisponible sur cette plateforme.",
        )
    elif emergency_stop:
        desktop = capability(
            "blocked",
            "Les actions DESKTOP sont bloquées par l’arrêt d’urgence SENTINEL.",
        )
    elif (
        not owner_authenticated
        or (authorized_applications == 0 and authorized_folders == 0)
    ):
        desktop = capability(
            "requires_authorization",
            f"{authorized_applications} application autorisée; "
            f"{authorized_folders} dossier autorisé.",
            ("Session propriétaire et autorisation explicite de chaque cible.",),
        )
    else:
        desktop = capability(
            "partial",
            f"{authorized_applications} application(s) et "
            f"{authorized_folders} dossier(s) autorisé(s); seules ces cibles "
            "sont accessibles.",
            ("Une autorisation distincte est requise pour chaque cible.",),
        )

    if not desktop_supported or not desktop_route_ready:
        browser = capability(
            "unavailable",
            "L’ouverture via le navigateur système n’est pas disponible.",
        )
    elif emergency_stop:
        browser = capability(
            "blocked",
            "L’ouverture d’URL est bloquée par l’arrêt d’urgence SENTINEL.",
        )
    elif not owner_authenticated:
        browser = capability(
            "requires_authorization",
            "L’ouverture d’URL exige une session propriétaire.",
        )
    else:
        browser = capability(
            "partial",
            "Peut transmettre une URL publique HTTP(S) ou une recherche YouTube "
            "au navigateur par défaut; ne contrôle ni les onglets, ni les pages, "
            "ni la lecture. Une confirmation est requise pour chaque action.",
        )

    if not has_route("/api/translate"):
        translate = capability("unavailable", "Le service de traduction est absent.")
    elif not configured:
        translate = capability(
            "requires_configuration",
            "Le service existe, mais aucun fournisseur IA n’est configuré.",
            ("Configurer un fournisseur IA.",),
        )
    else:
        translate = capability(
            "partial",
            "La traduction texte utilise le routeur IA; chaque envoi externe "
            "nécessite le consentement explicite de l’utilisateur.",
            ("Consentement explicite par traduction.",),
        )

    if not has_route("/api/games"):
        games = capability("unavailable", "Les routes de jeu ne sont pas chargées.")
    elif not database_ready:
        games = capability(
            "partial",
            "Les moteurs locaux peuvent être présents, mais la persistance des "
            "parties est indisponible.",
        )
    else:
        games = capability(
            "partial",
            "Les jeux locaux et leur progression sont disponibles; les conseils "
            "IA dépendent du fournisseur configuré.",
            (() if configured else ("Configurer un fournisseur pour les fonctions IA.",)),
        )

    if emergency_stop:
        sentinel = capability(
            "blocked",
            "L’arrêt d’urgence est actif; les opérations sensibles restent bloquées.",
        )
    elif database_ready:
        sentinel = capability(
            "operational",
            "Les contrôles de sécurité et l’état persistant sont chargés; "
            "l’arrêt d’urgence est inactif.",
        )
    else:
        sentinel = capability(
            "blocked",
            "L’état persistant de sécurité n’est pas disponible; mode sûr maintenu.",
        )

    memory_route_ready = has_route("/api/memory") and has_route("/api/griot/memories")
    memory = capability(
        "operational" if memory_route_ready and database_ready else "unavailable",
        "Mémoire locale et Griot accessibles."
        if memory_route_ready and database_ready
        else "La mémoire locale nécessite les routes et la base opérationnelles.",
    )

    documents = capability(
        "partial" if has_route("/api/translate") else "unavailable",
        "Import/export de texte brut uniquement; PDF et DOCX ne sont pas pris "
        "en charge.",
        ("Fichier TXT uniquement.",),
    )

    if not has_route("/api/perception/images/analyze"):
        multimodal = capability("unavailable", "L’analyse d’image n’est pas chargée.")
    elif not image_provider_configured:
        multimodal = capability(
            "requires_configuration",
            "L’analyse d’image exige une configuration Gemini valide.",
            ("Modèle Gemini et clé configurés côté backend.",),
        )
    else:
        multimodal = capability(
            "partial",
            "L’analyse d’image est routée vers Gemini; sa disponibilité effective "
            "dépend de la réponse du fournisseur. Audio et vidéo ne sont pas "
            "déclarés pris en charge.",
            ("Fournisseur Gemini joignable.",),
        )

    excluded_areas = {"auth", "health", "identity", "providers", "status"}
    registered_areas = sorted(
        {
            path.split("/")[2]
            for path in route_paths
            if path.startswith("/api/") and len(path.split("/")) > 2
        }
        - excluded_areas
    )

    return {
        "core": capability(
            core_status,
            (
                f"Routage IA disponible; fournisseur actif : {active_provider}."
                if active_provider_ready
                else f"Fournisseurs configurés : {', '.join(configured) or 'aucun'}."
            ),
            (() if active_provider_ready else ("Fournisseur IA actif requis.",)),
        ),
        "desktop": desktop,
        "browser": browser,
        "music": capability(
            "partial",
            "Lecture de fichiers locaux sélectionnés dans le navigateur; les "
            "fichiers choisis pour une session ne persistent pas après actualisation "
            "et la lecture dépend des codecs du navigateur.",
            ("Fichier local sélectionné et codec pris en charge.",),
        ),
        "translate": translate,
        "games": games,
        "sentinel": sentinel,
        "memory": memory,
        "documents": documents,
        "multimodal": multimodal,
        "other_api_areas": capability(
            "partial" if registered_areas else "unavailable",
            "Zones API enregistrées; leur présence seule ne garantit ni configuration "
            "ni autorisation.",
        )
        | {"areas": registered_areas},
    }


def format_capability_context(
    capabilities: dict[str, dict[str, object]],
) -> str:
    labels = {
        "core": "CORE",
        "desktop": "DESKTOP",
        "browser": "BROWSER",
        "music": "MUSIC",
        "translate": "TRANSLATE",
        "games": "GAMES",
        "sentinel": "SENTINEL",
        "memory": "Mémoire",
        "documents": "Documents",
        "multimodal": "Multimodalité",
    }
    status_labels = {
        "operational": "opérationnel",
        "partial": "partiel",
        "requires_authorization": "autorisation requise",
        "requires_configuration": "configuration requise",
        "unavailable": "indisponible",
        "blocked": "bloqué",
    }
    lines = [
        "ÉTAT DYNAMIQUE DES CAPACITÉS — instantané calculé depuis la configuration, "
        "les routes et les permissions chargées; ce n’est pas une autorisation d’agir."
    ]
    for key, label in labels.items():
        capability = capabilities[key]
        status = status_labels.get(str(capability["status"]), "inconnu")
        lines.append(f"- {label}: {status}. {capability['detail']}")
        requirements = capability.get("requirements")
        if isinstance(requirements, list) and requirements:
            lines.append(f"  Conditions: {'; '.join(str(item) for item in requirements)}")

    other_areas = capabilities.get("other_api_areas", {})
    if isinstance(other_areas, dict):
        areas = other_areas.get("areas", [])
        if isinstance(areas, list) and areas:
            lines.append(
                "- Autres zones API chargées (présence de routes uniquement): "
                + ", ".join(str(area) for area in areas)
                + ". Vérifie leurs conditions avant d’en promettre l’usage."
            )
    lines.append(
        "Quand l’utilisateur questionne ton identité ou tes capacités, réponds "
        "naturellement dans ta voix habituelle, sans réciter ce registre. "
        "Mentionne seulement les possibilités pertinentes et distingue clairement "
        "ce qui fonctionne, ce qui est limité et ce qui exige une autorisation ou "
        "une configuration. N’infère jamais une autorisation à partir de cette liste "
        "et ne promets jamais de contrôler une page, un onglet ou un média si ce "
        "n’est pas explicitement indiqué."
    )
    return "\n".join(lines)
