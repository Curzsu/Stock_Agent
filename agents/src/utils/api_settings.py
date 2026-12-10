"""Resolve and scope the analysis and synthesis providers for a research task."""

import os
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Literal, Mapping, NamedTuple


API_ENV_KEYS = (
    "OPENAI_COMPATIBLE_API_KEY",
    "OPENAI_COMPATIBLE_BASE_URL",
    "OPENAI_COMPATIBLE_MODEL",
)
PROFILE_ENV_KEY = "FINEX_API_ACTIVE_PROFILE"
ProfileId = Literal["A", "B", "C", "D", "E"]
PROFILE_IDS = ("A", "B", "C", "D", "E")
SummaryProfileMode = Literal["inherit", "model", "custom"]


class ApiSettings(NamedTuple):
    api_key: str
    base_url: str
    model: str


class SummaryProfile(NamedTuple):
    mode: SummaryProfileMode
    settings: ApiSettings

    def resolve(self, analysis: ApiSettings) -> ApiSettings:
        if self.mode == "custom":
            return self.settings
        if self.mode == "model":
            return analysis._replace(model=self.settings.model)
        return analysis


def active_profile() -> ProfileId:
    profile = os.getenv(PROFILE_ENV_KEY, "A")
    return profile if profile in PROFILE_IDS else "A"


def summary_profile_env_keys(profile: ProfileId) -> tuple[str, ...]:
    prefix = f"FINEX_API_{profile}_SUMMARY_"
    return (prefix + "MODE", *(prefix + field.upper() for field in ApiSettings._fields))


def read_summary_profile(profile: ProfileId, values: Mapping[str, str | None]) -> SummaryProfile:
    mode, *provider = (values.get(key) or "" for key in summary_profile_env_keys(profile))
    return SummaryProfile(mode if mode in {"model", "custom"} else "inherit", ApiSettings(*provider))


_analysis_settings: ContextVar[ApiSettings | None] = ContextVar("analysis_api_settings", default=None)
_summary_settings: ContextVar[ApiSettings | None] = ContextVar("summary_api_settings", default=None)
_summary_mode: ContextVar[str | None] = ContextVar("analysis_summary_mode", default=None)


def current_api_settings() -> ApiSettings:
    settings = _analysis_settings.get()
    if settings is not None:
        return settings
    return ApiSettings(*(os.getenv(key, "") for key in API_ENV_KEYS))


def default_summary_mode() -> str:
    return os.getenv("USE_LOCAL_MODEL", "api").lower()


def current_summary_mode() -> str:
    mode = _summary_mode.get()
    if mode is not None:
        return mode
    if read_summary_profile(active_profile(), os.environ).mode != "inherit":
        return "api"
    return default_summary_mode()


def current_summary_api_settings() -> ApiSettings:
    settings = _summary_settings.get()
    if settings is not None:
        return settings
    return read_summary_profile(active_profile(), os.environ).resolve(current_api_settings())


@contextmanager
def use_api_settings(settings: ApiSettings, *, summary_settings: ApiSettings | None = None,
                     summary_mode: str | None = None):
    token = _analysis_settings.set(settings)
    summary_token = _summary_settings.set(summary_settings if summary_settings is not None else settings)
    mode_token = _summary_mode.set(summary_mode)
    try:
        yield
    finally:
        _summary_mode.reset(mode_token)
        _summary_settings.reset(summary_token)
        _analysis_settings.reset(token)
