
from pydantic import BaseModel
from fastapi import UploadFile

class ChatRequest(BaseModel):
    message: str #消息内容
    student_id:int #学生id
    material_ids:list[int] # 文件id


class ChatResponse(BaseModel):
    reply: str
    called_tools: list[str] = []