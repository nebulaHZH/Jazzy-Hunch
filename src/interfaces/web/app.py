"""FastAPI Web 服务入口。"""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from src.agent.desk_coach import create_code_coach_agent
from src.agent.outline import create_card_coach_agent, create_outline_agent
from src.agent.teacher import create_model, create_teacher_agent
from src.errors import AppError
from src.interfaces.web.routers import chat, materials, plans, students, tts
from src.storage.db import init_db

FRONTEND_DIST = Path(__file__).resolve().parents[3] / "frontend" / "dist"


async def _handle_app_error(_: Request, exc: AppError) -> JSONResponse:
    """统一将业务异常转换为 HTTP JSON 响应。"""
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.message})


@asynccontextmanager
async def lifespan(app: FastAPI):
    load_dotenv()

    # 初始化数据库
    init_db()
    # 初始化模型与私教 Agent 单例
    model = create_model(
        api_key=os.getenv("LLM_API_KEY", "").strip(),
        base_url=os.getenv("LLM_BASE_URL", "https://api.deepseek.com").strip(),
        model_name=os.getenv("LLM_MODEL", "deepseek-chat").strip(),
    )
    app.state.teacher_agent = create_teacher_agent(model)
    app.state.outline_agent = create_outline_agent(model)
    app.state.card_coach_agent = create_card_coach_agent(model)
    app.state.code_coach_agent = create_code_coach_agent(model)
    yield


def create_app() -> FastAPI:
    """创建并装配 FastAPI 应用（API 路由 + 可选前端静态资源）。"""
    application = FastAPI(title="Super Teacher Agent API", lifespan=lifespan)
    application.add_exception_handler(AppError, _handle_app_error)

    application.include_router(chat.router)
    application.include_router(plans.router)
    application.include_router(students.router)
    application.include_router(materials.router)
    application.include_router(tts.router)

    application.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    if FRONTEND_DIST.is_dir():
        application.mount(
            "/",
            StaticFiles(directory=FRONTEND_DIST, html=True),
            name="frontend",
        )

    return application


app = create_app()


def main() -> None:
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run(app, host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()
