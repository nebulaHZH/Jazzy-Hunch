"""PydanticAI 私教 Agent 工厂与模型构建。"""

from __future__ import annotations

from typing import Any

from pydantic_ai import Agent
from pydantic_ai.models.openai import OpenAIChatModel
from pydantic_ai.providers.openai import OpenAIProvider

from src.agent.deps import TeacherDeps
from src.agent.prompts import build_system_prompt
from src.agent.tools import register_tools


def create_model(api_key: str, base_url: str, model_name: str) -> OpenAIChatModel:
    """创建 OpenAI 兼容的聊天模型。"""
    provider = OpenAIProvider(base_url=base_url, api_key=api_key)
    return OpenAIChatModel(model_name, provider=provider)


def create_teacher_agent(model: Any) -> Agent[TeacherDeps, str]:
    """创建绑定 TeacherDeps 与基础工具的私教 Agent。"""
    agent: Agent[TeacherDeps, str] = Agent(
        model=model,
        deps_type=TeacherDeps,
        output_type=str,
    )

    @agent.system_prompt
    def dynamic_system_prompt() -> str:
        """每次对话动态注入当前时间与教学提示词。"""
        return build_system_prompt()

    #工具注册
    register_tools(agent)
    return agent
