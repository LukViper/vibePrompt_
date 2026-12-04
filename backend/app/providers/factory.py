"""Build primary failover chain and optional critic from settings."""

from __future__ import annotations

from dataclasses import dataclass

from app.config import Settings
from app.providers.base import ModelProvider
from app.providers.failover import (
    CRITIC_ELIGIBLE_PROVIDERS,
    FailoverPrimaryProvider,
)
from app.providers.gemini import GeminiProvider
from app.providers.groq import build_groq_provider
from app.providers.openrouter import build_openrouter_provider
from app.providers.qwen import build_qwen_provider


@dataclass
class ProviderBundle:
    primary: FailoverPrimaryProvider
    critic: ModelProvider | None
    using_offline_primary: bool = False
    chain_providers: list[ModelProvider] | None = None


def _build_named_provider(
    name: str,
    settings: Settings,
    *,
    for_critic: bool = False,
) -> ModelProvider | None:
    timeout = settings.provider_timeout_seconds
    tokens = settings.max_output_tokens
    retries = settings.max_retries

    if for_critic and name not in CRITIC_ELIGIBLE_PROVIDERS:
        return None

    if name == "gemini":
        if for_critic:
            return None
        return GeminiProvider(
            settings.gemini_api_key,
            settings.gemini_model,
            timeout=timeout,
            max_output_tokens=tokens,
            max_retries=retries,
        )
    if name == "openrouter":
        if for_critic:
            return None
        return build_openrouter_provider(
            settings.openrouter_api_key,
            settings.openrouter_model,
            base_url=settings.openrouter_base_url,
            site_url=settings.openrouter_site_url,
            app_name=settings.openrouter_app_name,
            timeout=timeout,
            max_output_tokens=tokens,
            max_retries=retries,
        )
    if name == "groq":
        return build_groq_provider(
            settings.groq_api_key,
            settings.groq_model,
            base_url=settings.groq_base_url,
            timeout=timeout,
            max_output_tokens=tokens,
            max_retries=retries,
            supports_primary=not for_critic,
            supports_critic=True,
        )
    if name == "qwen":
        return build_qwen_provider(
            settings.qwen_api_key,
            settings.free_tier_model,
            base_url=settings.qwen_base_url,
            timeout=timeout,
            max_output_tokens=tokens,
            max_retries=retries,
            supports_primary=not for_critic,
            supports_critic=True,
        )
    return None


def build_critic_provider(settings: Settings) -> ModelProvider | None:
    """Pick the first available critic-eligible provider from CRITIC_PROVIDER_ORDER."""
    if not settings.critic_enabled:
        return None

    for name in settings.critic_order_list:
        provider = _build_named_provider(name, settings, for_critic=True)
        if provider is not None and provider.is_available():
            return provider
    return None


def build_providers(settings: Settings) -> ProviderBundle:
    chain: list[ModelProvider] = []
    for name in settings.provider_order_list:
        provider = _build_named_provider(name, settings)
        if provider is not None:
            chain.append(provider)

    primary = FailoverPrimaryProvider(
        chain,
        per_provider_timeout=settings.provider_timeout_seconds,
        total_budget_seconds=settings.failover_total_budget_seconds,
    )

    critic = None if settings.demo_mode else build_critic_provider(settings)

    force_offline = settings.demo_mode or not settings.primary_configured
    return ProviderBundle(
        primary=primary,
        critic=critic,
        using_offline_primary=force_offline,
        chain_providers=[] if settings.demo_mode else chain,
    )
