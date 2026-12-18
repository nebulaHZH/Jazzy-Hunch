from fastapi import APIRouter



router = APIRouter(prefix="/create_plan", tags=["Chat"])


@router.post("/chat")
def create_plan():return {"message": "Hello, World!"}
    



