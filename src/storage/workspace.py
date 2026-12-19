from __future__ import annotations

import json
from pathlib import Path
from uuid import uuid4

CONFIG_PATH = Path.home() / ".jazzy-hunch" / "workspaces.json"


def load_config() -> dict:
    if not CONFIG_PATH.exists():
        return {"active_id": None, "workspaces": []}
    try:
        return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return {"active_id": None, "workspaces": []}


def save_config(data: dict) -> None:
    CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    # 先写临时文件再原子替换，防止中途崩溃把配置写空
    tmp = CONFIG_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(CONFIG_PATH)


def add_workspace(root_path: str | Path, name: str = "") -> dict:
    resolved = Path(root_path).expanduser().resolve()
    if not resolved.is_dir():
        raise ValueError(f"目录不存在：{resolved}")

    data = load_config()
    # 同一个目录已存在就直接复用
    for ws in data["workspaces"]:
        if ws["root_path"] == str(resolved):
            data["active_id"] = ws["id"]
            save_config(data)
            return ws

    ws = {
        "id": f"ws_{uuid4().hex[:8]}",
        "name": name.strip() or resolved.name,
        "root_path": str(resolved),
    }
    data["workspaces"].append(ws)
    data["active_id"] = ws["id"]
    save_config(data)
    return ws