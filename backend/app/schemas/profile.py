from pydantic import BaseModel, Field


class ProfileCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    target_role: str = ""


class ProfileUpdate(BaseModel):
    name: str | None = None
    target_role: str | None = None


class ProfileOut(BaseModel):
    id: str
    name: str
    target_role: str
    created_at: str


class RollbackRequest(BaseModel):
    version_id: str