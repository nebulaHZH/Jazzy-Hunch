# Super Teacher Agent（真人感 AI 私教 · 5 层解耦骨架）

这是一个基于 **Python + PydanticAI** 的极简学习项目，专门用来边做边学 Agent 核心原理，并解决 NotebookLM **不能分章节、知识点罗列枯燥、没有教学闭环与记忆** 的痛点。

项目采用面向多端扩展（CLI + 网页教室 + 手机 IM 主动督促）的 **5 层单向依赖架构**。

---

## 快速开始

1. **安装依赖**（需要 Python 3.11+ 和 `uv`）：
   ```powershell
   uv sync
   ```

2. **配置大模型 API**：
   复制 `.env.example` 为 `.env`，填入你的 `LLM_API_KEY`、`LLM_BASE_URL` 和 `LLM_MODEL`（默认预设为 DeepSeek，也支持 OpenAI / Gemini / 通义千问 / 本地 Ollama）。

3. **启动 CLI 教室**：
   ```powershell
   uv run python main.py
   ```
   （或 `uv run python -m src.interfaces.cli`）

4. **开始上课**：
   - 输入 `/add 你的资料.md`（支持 `.md`、`.txt`、`.pdf`）
   - 输入 `开始学习` 或 `/nudge`，观察老师如何自己翻书、制定分章节计划、并用生动类比带学。

---

## 5 层工程架构（单向依赖：`interfaces → services → agent & storage → domain`）

```text
main.py                      # 根启动入口
src/
├── domain/                  # 1. 领域模型层（纯数据结构，零外部依赖）
│   └── models.py            #    Chapter, StudyPlan, StudentMemory
├── storage/                 # 2. 记忆与资料层（JSON/文件 → 未来无缝换 SQLite/RAG）
│   ├── memory_store.py      #    MemoryStore（计划、小本本、对话历史持久化）
│   └── ingest.py            #    文档解析（.txt/.md/.pdf）与切片读取
├── agent/                   # 3. Agent 大脑层（PydanticAI 核心）
│   ├── prompts.py           #    动态系统提示词（实时注入进度与小本本）
│   ├── tools.py             #    @agent.tool 工具集（翻书、建计划、改进度、记小本本）
│   └── teacher.py           #    create_model & create_teacher_agent 工厂
├── services/                # 4. 业务编排层（多端复用，未来加定时心跳调度）
│   └── session.py           #    TeacherSession（多轮对话、工具追踪、proactive_checkin）
└── interfaces/              # 5. 多端接入层（只调 services/，彼此互不干扰）
    └── cli.py               #    Phase 1: Rich 命令行教室
```

---

## 下一步演进路线

- **Phase 2（网页教室）**：在 `src/interfaces/` 下新增 `web/`（FastAPI + 前端），复用 `TeacherSession` 和 `MemoryStore`，左侧展示章节树与小本本，右侧沉浸式上课。
- **Phase 3（手机端主动督促）**：在 `src/services/` 新增定时心跳调度器，在 `src/interfaces/` 下新增 `im/`（飞书 / Telegram Bot），到复习时间主动敲你抽查。
