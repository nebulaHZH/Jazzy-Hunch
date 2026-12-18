import uvicorn
from fastapi.middleware.cors import CORSMiddleware
from fastapi import FastAPI
from src.interfaces.web.routers import chat, materials, plans, progress, students

def main():

    app = FastAPI(title="Super Teacher Agent API")

    app.include_router(chat.router)
    app.include_router(plans.router)
    app.include_router(progress.router)
    app.include_router(students.router)
    app.include_router(materials.router)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )
    uvicorn.run(app, host="0.0.0.0", port=8000)


if __name__ == "__main__":
    main()
