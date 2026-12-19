"""学生 HTTP 路由。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Response, status

from src.interfaces.web.deps import get_student_service
from src.interfaces.web.schemas.student import (
    StudentCreateRequest,
    StudentResponse,
    StudentUpdateRequest,
)
from src.services.student import StudentService

router = APIRouter(prefix="/api/students", tags=["Students"])


@router.post("", response_model=StudentResponse, status_code=status.HTTP_201_CREATED)
def create_student(
    req: StudentCreateRequest,
    service: StudentService = Depends(get_student_service),
) -> StudentResponse:
    """创建学生。"""
    record = service.create_student(name=req.name, learning_style=req.learning_style)
    return StudentResponse.model_validate(record)


@router.get("", response_model=list[StudentResponse])
def list_students(
    service: StudentService = Depends(get_student_service),
) -> list[StudentResponse]:
    """查询学生列表。"""
    return [StudentResponse.model_validate(item) for item in service.list_students()]


@router.get("/{student_id}", response_model=StudentResponse)
def get_student(
    student_id: int,
    service: StudentService = Depends(get_student_service),
) -> StudentResponse:
    """按 ID 查询学生。"""
    record = service.get_student(student_id)
    return StudentResponse.model_validate(record)


@router.patch("/{student_id}", response_model=StudentResponse)
def update_student(
    student_id: int,
    req: StudentUpdateRequest,
    service: StudentService = Depends(get_student_service),
) -> StudentResponse:
    """部分更新学生信息。"""
    record = service.update_student(
        student_id=student_id,
        name=req.name,
        learning_style=req.learning_style,
    )
    return StudentResponse.model_validate(record)


@router.delete("/{student_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_student(
    student_id: int,
    service: StudentService = Depends(get_student_service),
) -> Response:
    """删除学生。"""
    service.delete_student(student_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
