"""业务异常定义。"""

from __future__ import annotations


class AppError(Exception):
    """业务异常基类。"""

    default_message: str = "请求处理失败"
    status_code: int = 400

    def __init__(self, message: str = "") -> None:
        self.message = message or self.default_message
        super().__init__(self.message)


class MaterialNoNameError(AppError):
    """文件名为空。"""

    default_message = "文件名不能为空"
    status_code = 400


class MaterialNotFoundError(AppError):
    """文件未找到。"""

    default_message = "文件未找到"
    status_code = 404


class MaterialEmptyError(AppError):
    """文件内容为空。"""

    default_message = "上传的文件不能为空"
    status_code = 400


class MaterialTooLargeError(AppError):
    """文件大小超过上限。"""

    default_message = "文件过大，最大支持 20MB"
    status_code = 413


class StudentNotFoundError(AppError):
    """学生未找到。"""

    default_message = "学生未找到"
    status_code = 404


class StudentNameEmptyError(AppError):
    """学生姓名为空。"""

    default_message = "学生姓名不能为空"
    status_code = 400


class StudentConflictError(AppError):
    """学生存在关联数据，无法删除。"""

    default_message = "该学生仍有关联的学习计划或进度，无法删除"
    status_code = 409


class OutlineGenerationError(AppError):
    """AI 拆解资料骨架失败。"""

    default_message = "生成知识骨架失败，请稍后重试"
    status_code = 502


class TTSEmptyTextError(AppError):
    """语音合成文本为空。"""

    default_message = "要朗读的文本不能为空"
    status_code = 400


class TTSSynthesisError(AppError):
    """语音合成服务失败。"""

    default_message = "语音合成失败，请稍后重试"
    status_code = 502


class CodeInspectError(AppError):
    """实时代码检查服务失败。"""

    default_message = "代码检查失败，请稍后重试"
    status_code = 502

