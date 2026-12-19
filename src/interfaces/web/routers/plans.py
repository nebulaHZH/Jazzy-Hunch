from src.interfaces.web.schemas.plan import ChatRequest
from fastapi import APIRouter



router = APIRouter(prefix="/create_plan", tags=["Chat"])


@router.post("/chat")
def create_plan(req:ChatRequest):
    
    
    pass
    



