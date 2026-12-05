from typing import Literal

from pydantic import BaseModel, Field


class SimulationRequest(BaseModel):
    cpu_pct: float = Field(50, ge=0, le=100)
    mem_pct: float = Field(50, ge=0, le=100)
    db_connections: float = Field(20, ge=0, le=100000)
    traffic_multiplier: float = Field(1.0, ge=0.1, le=5.0)
    disk_pct: float | None = Field(None, ge=0, le=100)
    trend: Literal["steady", "rising"] = "steady"


class ReplayRequest(BaseModel):
    scenario: Literal["memory_leak", "cpu_saturation", "db_exhaustion", "disk_fill", "latency_spiral"] = "memory_leak"
    seed: int | None = None


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=1024)
    remember_me: bool = False


class RegistrationRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=3, max_length=254)
    password: str = Field(..., min_length=1, max_length=1024)
    confirm_password: str = Field(..., min_length=1, max_length=1024)
