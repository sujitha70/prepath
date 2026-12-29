from pydantic import BaseModel, EmailStr, Field


class SignupRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    name: str | None = Field(default=None, max_length=120)
    target_role: str | None = Field(default=None, max_length=120)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class ForgotRequest(BaseModel):
    email: EmailStr


class ResetRequest(BaseModel):
    email: EmailStr
    code: str = Field(min_length=4, max_length=8)
    new_password: str = Field(min_length=8, max_length=128)


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    target_role: str | None = Field(default=None, max_length=120)
    grad_year: int | None = Field(default=None, ge=2000, le=2100)


class SuggestionPatch(BaseModel):
    status: str


class InterviewCreate(BaseModel):
    resume_id: str
    type: str = "mixed"
    repo_id: str | None = None


class AnswerCreate(BaseModel):
    question_id: str
    text: str = Field(min_length=1, max_length=12000)
    # F18: the candidate says she is answering in Tenglish; convert before scoring.
    tenglish: bool = False


class RepoCreate(BaseModel):
    url: str = Field(min_length=3, max_length=300)


class QuizCreate(BaseModel):
    topic: str | None = Field(default=None, max_length=60)
    type: str = "topic"
    count: int | None = Field(default=None, ge=3, le=12)


class QuizAnswer(BaseModel):
    item_id: str
    choice: int | None = None


class QuizAttemptCreate(BaseModel):
    answers: list[QuizAnswer] = Field(default_factory=list)
