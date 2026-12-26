"""Encrypt immutable provider settings and retain references to revoked versions."""

import base64
import hmac
import json
from uuid import uuid4

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException


def save_version(conn, key: str, profile: str, settings: tuple[str, str, str],
                 summary_settings: tuple[str, str, str] | None = None):
    if not key:
        raise HTTPException(503, "请先设置 FINEX_MODEL_CONFIG_KEY")
    try:
        cipher = Fernet(key)
    except ValueError as exc:
        raise HTTPException(503, "FINEX_MODEL_CONFIG_KEY 格式无效") from exc
    # Retain the legacy "api" slot so existing stored fingerprints stay stable.
    values = (profile, *settings, "api")
    # Keep the original fingerprint when both roles share the same provider.
    if summary_settings is not None and summary_settings != settings:
        values = (*values, summary_settings)
    payload = json.dumps(values, ensure_ascii=False).encode()
    fingerprint = hmac.digest(base64.urlsafe_b64decode(key), b"FINEX model version\0" + payload, "sha256").hex()
    existing = conn.execute(
        "SELECT id, revoked_at FROM model_config_versions WHERE fingerprint = %s FOR SHARE", (fingerprint,),
    ).fetchone()
    if existing:
        if existing["revoked_at"] is not None:
            raise HTTPException(409, "当前模型配置版本已撤销，请更新本机模型配置后重新提交")
        return existing["id"]
    version_id = uuid4()
    conn.execute(
        "INSERT INTO model_config_versions (id, profile, fingerprint, ciphertext) VALUES (%s, %s, %s, %s)",
        (version_id, profile, fingerprint, cipher.encrypt(payload)),
    )
    return version_id


def read_version(conn, key: str, version_id) -> tuple[str, str, str, tuple[str, str, str] | None]:
    row = conn.execute(
        "SELECT ciphertext FROM model_config_versions WHERE id = %s AND revoked_at IS NULL FOR SHARE", (version_id,),
    ).fetchone()
    if row and key:
        try:
            _, secret, url, model, _summary_mode, *extra = json.loads(Fernet(key).decrypt(row["ciphertext"]))
            if not extra:
                return secret, url, model, None
            if (len(extra) == 1 and isinstance(extra[0], list) and len(extra[0]) == 3
                    and all(isinstance(value, str) for value in extra[0])):
                return secret, url, model, tuple(extra[0])
        except (InvalidToken, ValueError, TypeError):
            pass
    raise HTTPException(409, "原模型配置版本已撤销或不可读取，请重新提交研究")
