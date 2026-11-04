"""SPA 静态服务的缓存头（2026-11-04 白屏事故的回归测试）。

事故链：index.html 无缓存头 → 浏览器启发式缓存旧 html → 前端重建后哈希轮换
→ 旧 html 引用的资源 404 → 主包加载失败白屏。契约：html 文档一律 no-cache
（回源校验、ETag 命中 304）；/assets/ 内容哈希文件名可长期不可变缓存；
/api/ 响应不添缓存头。
"""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from dataset_factory.api.app import create_app


@pytest.fixture
def spa_client(tmp_path: Path) -> TestClient:
    """带最小 SPA 形状（index.html ＋一个哈希资源）的客户端。"""
    (tmp_path / "index.html").write_text(
        '<html><script src="/assets/index-abc123.js"></script></html>',
        encoding="utf-8",
    )
    assets = tmp_path / "assets"
    assets.mkdir()
    (assets / "index-abc123.js").write_text("console.log(1)", encoding="utf-8")
    return TestClient(create_app(frontend_dir=tmp_path))


def test_index_html_is_no_cache(spa_client: TestClient) -> None:
    """入口文档必须回源校验——缓存的旧 html 是白屏事故的第一环。"""
    response = spa_client.get("/")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-cache"


def test_hashed_assets_are_immutable(spa_client: TestClient) -> None:
    """哈希资源可长期缓存：文件名变＝URL变，不担旧内容命中。"""
    response = spa_client.get("/assets/index-abc123.js")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "public, max-age=31536000, immutable"


def test_api_responses_get_no_cache_header(spa_client: TestClient) -> None:
    """/api/ 不归 SPA 缓存中间件管（SSE／JSON 各有各的语义）。"""
    response = spa_client.get("/api/definitely-not-a-route")
    assert response.status_code in (404, 405)
    assert "cache-control" not in response.headers
