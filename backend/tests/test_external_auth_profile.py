"""Externally authenticated (Google/Supabase) profiles on the NOT NULL password_hash schema."""

from __future__ import annotations

from app.persistence.user_store import UserStore


def _store(tmp_path) -> UserStore:
    return UserStore(str(tmp_path / "users.db"))


def test_google_profile_is_created(tmp_path):
    store = _store(tmp_path)
    user = store.upsert_supabase_user(
        user_id="google_123",
        email="New@Example.com",
        display_name="New User",
        auth_provider="google",
    )
    assert user.id == "google_123"
    assert user.email == "new@example.com"
    assert user.auth_provider == "google"
    # Never a usable password: empty sentinel is falsy, so password login is rejected.
    assert not user.password_hash


def test_google_profile_refresh_is_idempotent(tmp_path):
    store = _store(tmp_path)
    store.upsert_supabase_user(user_id="google_123", email="a@example.com", auth_provider="google")
    again = store.upsert_supabase_user(
        user_id="google_123",
        email="a@example.com",
        display_name="Renamed",
        auth_provider="google",
    )
    assert again.display_name == "Renamed"
    assert not again.password_hash


def test_google_user_sharing_email_with_legacy_account_gets_separate_profile(tmp_path):
    store = _store(tmp_path)
    legacy = store.create_user(email="shared@example.com", password_hash="hash")
    google = store.upsert_supabase_user(
        user_id="google_999",
        email="shared@example.com",
        auth_provider="google",
    )
    assert google.id != legacy.id
    # Legacy password account is untouched.
    assert store.get_user(legacy.id).password_hash == "hash"
