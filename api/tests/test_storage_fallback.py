"""Unit tests for storage.py automatic PostgreSQL media_blobs fallback when S3 fails."""

from __future__ import annotations

from botocore.exceptions import ClientError

from app.services import storage


def test_storage_falls_back_to_db_on_s3_client_error(monkeypatch) -> None:  # noqa: ANN001
    fake_store: dict[str, tuple[bytes, str]] = {}

    class FailingS3Client:
        def head_bucket(self, **_kwargs):  # noqa: ANN003, ANN201
            raise ClientError({"Error": {"Code": "403", "Message": "Forbidden"}}, "HeadBucket")

        def put_object(self, **_kwargs):  # noqa: ANN003, ANN201
            raise ClientError({"Error": {"Code": "403", "Message": "Forbidden"}}, "PutObject")

        def get_object(self, **_kwargs):  # noqa: ANN003, ANN201
            raise ClientError({"Error": {"Code": "403", "Message": "Forbidden"}}, "GetObject")

    monkeypatch.setattr(storage, "_s3_down_until", 0.0)
    monkeypatch.setattr(storage, "_bucket_ready", set())
    monkeypatch.setattr(storage, "_s3_configured", lambda: True)
    monkeypatch.setattr(storage, "_client", lambda: FailingS3Client())
    monkeypatch.setattr(
        storage,
        "_db_put_blob",
        lambda key, data, ct: fake_store.__setitem__(key, (data, ct)),
    )
    monkeypatch.setattr(storage, "_db_get_blob", lambda key: fake_store.get(key))
    monkeypatch.setattr(storage, "_db_delete_blob", lambda key: fake_store.pop(key, None))

    storage.put_object("indore/incidents/1/a.jpg", b"jpeg-bytes", "image/jpeg")
    assert storage.get_object("indore/incidents/1/a.jpg") == (b"jpeg-bytes", "image/jpeg")

    storage.delete_object("indore/incidents/1/a.jpg")
    assert storage.get_object("indore/incidents/1/a.jpg") is None
