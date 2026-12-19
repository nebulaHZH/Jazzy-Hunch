"""FastAPI Web 服务入口。"""

from __future__ import annotations

from src.storage.db import init_db
import os
from src.agent.teacher import create_model, create_teacher_agent
from dotenv import load_dotenv
from contextlib import asynccontextmanager
import uvicorn
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from src.errors import AppError
from src.interfaces.web.routers import chat, materials, plans, progress, students


async def _handle_app_error(_: Request, exc: AppError) -> JSONResponse:
    """统一将业务异常转换为 HTTP JSON 响应。"""
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.message})


# 注入agent
@asynccontextmanager
async def lifespan(app:FastAPI):
    load_dotenv()

    # 初始化数据库
    init_db()
    # 初始化模型
    model = create_model(
        api_key=os.getenv("LLM_API_KEY", "").strip(),
        base_url=os.getenv("LLM_BASE_URL", "https://api.deepseek.com").strip(),
        model_name=os.getenv("LLM_MODEL", "deepseek-chat").strip(),
    )
    app.state.teacher_agent = create_teacher_agent(model)
    yield

def main() -> None:
    app = FastAPI(title="Super Teacher Agent API",lifespan=lifespan)
    app.add_exception_handler(AppError, _handle_app_error)

    app.include_router(chat.router)
    app.include_router(plans.router)
    # app.include_router(progress.router)
    app.include_router(students.router)
    app.include_router(materials.router)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )
    uvicorn.run(app, host="0.0.0.0", port=8000)


if __name__ == "__main__":
    main()
