"""PydanticAI teacher agent factory and LLM model builder."""

from __future__ import annotations

from typing import Any

from pydantic_ai import Agent, RunContext
from pydantic_ai.models.openai import OpenAIChatModel
from pydantic_ai.providers.openai import OpenAIProvider

from src.agent.prompts import build_system_prompt
from src.agent.tools import register_tools
from src.storage.memory_store import MemoryStore


def create_model(api_key: str, base_url: str, model_name: str) -> OpenAIChatModel:
    """Create an OpenAI-compatible chat model for PydanticAI."""
    provider = OpenAIProvider(base_url=base_url, api_key=api_key)
    return OpenAIChatModel(model_name, provider=provider)


def create_teacher_agent(model: Any) -> Agent[MemoryStore, str]:
    """Build the PydanticAI Teacher Agent with dynamic system prompt and tools."""
    agent: Agent[MemoryStore, str] = Agent(
        model=model,
        deps_type=MemoryStore,
        output_type=str,
    )

    @agent.system_prompt
    def dynamic_system_prompt(ctx: RunContext[MemoryStore]) -> str:
        """Inject live materials, study plan, and student memory into every turn."""
        return build_system_prompt(ctx.deps)

    register_tools(agent)
    return agent
