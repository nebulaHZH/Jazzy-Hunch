# AGENTS.md — `Jazzy-Hunch` 项目约束

> 通用工程纪律见全局 `~/.gemini/GEMINI.md`；本文件仅记录本项目专属架构、接线点与验证命令。

## 技术栈与现状

- **运行与工具链**：Python 3.11+，依赖与命令统一通过 `uv run ...` 执行。
- **技术栈**：FastAPI + SQLModel + PostgreSQL/pgvector + PydanticAI。
- **迁移现状**：仓库正从早期 CLI/JSON 原型迁移至此架构，`README.md`、旧测试与部分空占位文件可能与 `src/` 现状不一致；动手前务必以 `src/` 实际代码为准，遇到两套模型/路由未对齐先说明。

## 5 层单向依赖

`interfaces → services → agent & storage → domain`

- `src/domain/`：领域与 SQLModel 表模型；禁止依赖其他业务层或 Web 框架。
- `src/storage/`：数据库会话、Repository、文件存储与文档解析；只负责持久化与读写，不承载业务编排或 HTTP 逻辑。
- `src/agent/`：PydanticAI 模型工厂、提示词、工具集；不得依赖 `fastapi` 或路由层。
- `src/services/`：业务编排、状态流转与领域错误；不得依赖 `interfaces/` 或 `fastapi.HTTPException`。
- `src/interfaces/web/`：FastAPI 路由、Schema、依赖注入（`deps.py`）；保持薄层，只做参数校验、调用 `services` 和错误转 HTTP 响应。
- **历史遗留提醒**：`src/errors.py` 目前直接定义了 `fastapi.HTTPException`，新代码不要把该写法扩散到 `services/`、`storage/`、`agent/`、`domain/` 中。

## 项目接线检查点

- 新增或改造 Web 路由 → 在 `src/interfaces/web/app.py` 完成注册并核对导入。
- 新增 Service 或 Repository → 在 `src/interfaces/web/deps.py` 接入依赖注入。
- 涉及数据库表结构改动 → 同步核对 `src/domain/models.py` 与 `src/storage/db.py`；删表/删字段等破坏性变更先确认。

## 验证命令与风险说明

- **单元测试**：`uv run python -m unittest discover -s tests`（若因历史重构导致旧测试失配，如实报告失配原因与具体报错，不要掩盖）。
- **最小导入/烟雾检查**：`uv run python -c "import <目标模块>"`。
- **外部依赖边界**：未连接真实 PostgreSQL（`DATABASE_URL`）或未调用真实 LLM API（`LLM_API_KEY`）时，必须在最终回复的“未验证范围与风险”中明确说明。
