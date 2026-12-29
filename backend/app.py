"""DeltaFStation 应用入口。

四个页面：首页 / 数据管理 / 每日打分 / 回测中心（React SPA，构建产物在 frontend/dist）。
所有接口挂在 /api 下，统一 {ok, data} 响应格式（见 backend/api/__init__.py）。

启动：python run.py（或 df）
"""
from __future__ import annotations

import logging
from pathlib import Path

from flask import Flask, Response, request
from flask_cors import CORS

from backend.api import fail, ok
from backend.api.backtest_api import backtest_bp
from backend.api.catchup_api import catchup_bp
from backend.api.data_api import data_bp
from backend.api.job_api import job_bp
from backend.api.score_api import score_bp
from backend.core.config import get_config
from backend.core.lake import get_lake
from backend.core.meta_db import get_meta_db
from backend.core.snapshots import get_score_store

BASE_DIR = Path(__file__).resolve().parents[1]
DIST_DIR = BASE_DIR / "frontend" / "dist"

_FALLBACK_HTML = """<!doctype html>
<html lang="zh-CN">
  <head><meta charset="utf-8"><title>DeltaFStation</title></head>
  <body>
    <h1>DeltaFStation</h1>
    <p>前端尚未构建。请在项目根目录执行 <code>df build</code>（或 <code>cd frontend &amp;&amp; npm install &amp;&amp; npm run build</code>）。</p>
  </body>
</html>
"""


def _index_html() -> str:
    """读取前端构建产物 index.html；尚未构建时返回提示页（不阻止服务启动）。"""
    index = DIST_DIR / "index.html"
    if index.exists():
        return index.read_text(encoding="utf-8")
    return _FALLBACK_HTML


def _spa_response(status: int = 200) -> Response:
    return Response(_index_html(), status=status, mimetype="text/html")


logger = logging.getLogger(__name__)


def _health_payload() -> dict:
    """汇总数据与打分状态，供首页与健康检查使用。"""
    cfg = get_config()
    lake = get_lake()
    store = get_score_store()

    datasets = {}
    for name in ("bars", "valuation", "adj_factor", "fundamental", "universe", "calendar"):
        datasets[name] = {
            "exists": lake.exists(name),
            "latest_date": lake.latest_date(name) if name in ("bars", "valuation") else None,
        }

    universe_count = 0
    if lake.exists("universe"):
        try:
            universe_count = int(len(lake.read("universe", columns=["code"])))
        except Exception:
            universe_count = 0

    return {
        "version": cfg.version,
        "datasets": datasets,
        "universe_count": universe_count,
        "score": {
            "versions": store.versions(),
            "latest_date": store.latest_date(),
        },
        "schedule": {
            "update_time": cfg.get("schedule.update_time"),
            "enabled": bool(cfg.get("schedule.enabled")),
        },
    }


def create_app() -> Flask:
    cfg = get_config()
    cfg.paths.ensure()
    get_meta_db()  # 确保 SQLite 表已创建

    app = Flask(
        __name__,
        static_folder=str(DIST_DIR / "assets"),
        static_url_path="/assets",
    )
    app.config["DELTAF_CONFIG"] = cfg
    app.json.ensure_ascii = False
    CORS(app)

    logging.basicConfig(
        level=logging.DEBUG if cfg.debug else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )

    # ---------- API ----------
    app.register_blueprint(data_bp, url_prefix="/api")
    app.register_blueprint(score_bp, url_prefix="/api")
    app.register_blueprint(backtest_bp, url_prefix="/api")
    app.register_blueprint(job_bp, url_prefix="/api")
    app.register_blueprint(catchup_bp, url_prefix="/api")

    @app.get("/api/health")
    def health():
        try:
            return ok(_health_payload())
        except Exception as exc:  # pragma: no cover
            logger.exception("health check failed")
            return fail("health_error", str(exc), 500)

    # ---------- 页面（React SPA，四个路由都返回同一份 index.html） ----------
    @app.get("/")
    @app.get("/data")
    @app.get("/scores")
    @app.get("/backtest")
    def page_spa():
        return _spa_response()

    # ---------- 错误处理 ----------
    @app.errorhandler(404)
    def not_found(error):
        if request.path.startswith("/api/"):
            return fail("not_found", f"接口不存在: {request.path}", 404)
        return _spa_response(404)

    @app.errorhandler(500)
    def internal_error(error):
        logger.exception("unhandled error: %s", error)
        return fail("internal_error", "服务端错误，请查看日志", 500)

    return app


if __name__ == "__main__":
    app = create_app()
    conf = get_config()
    app.run(host=conf.host, port=conf.port, debug=conf.debug)
