from fastapi import APIRouter, Depends, HTTPException, File, UploadFile, Request
from sqlalchemy.orm import Session
from database import get_db
import models
import schemas
from auth import get_current_user
from ai_brain import ask_gemini
from limiter import limiter
from datetime import date
import shutil
import os
import time

from pydantic import BaseModel

# Phase 2: Memory System integration
from services.memory_service import MemoryService
from services.student_model_service import StudentModelService

class CodeReviewRequest(BaseModel):
    code: str
    language: str

router = APIRouter(tags=["AI Tutor"])

FREE_DAILY_AI_LIMIT = 3
PRO_DAILY_AI_LIMIT = 100


def _check_ai_limit(db: Session, user: models.User) -> tuple[bool, int, int]:
    """
    Check if user has hit their daily AI message limit.
    Returns: (is_allowed, messages_used, daily_limit)
    """
    try:
        # 1. Admins and teachers have unlimited access
        from routers.users import _is_admin
        if _is_admin(user):
            return True, 0, -1

        # 2. Get or create today's usage for the user
        today = date.today()
        usage = db.query(models.AIUsage).filter(
            models.AIUsage.user_id == user.id,
            models.AIUsage.usage_date == today
        ).first()
        
        if not usage:
            usage = models.AIUsage(user_id=user.id, usage_date=today, message_count=0)
            db.add(usage)
            db.commit()

        # 3. Check subscription status
        sub = db.query(models.Subscription).filter(
            models.Subscription.user_id == user.id
        ).first()
        is_pro = sub and sub.is_pro
        
        # 4. Enforce limits
        if is_pro:
            # Enforce fair usage limit silently (prevent abuse)
            is_allowed = usage.message_count < PRO_DAILY_AI_LIMIT
            # Return -1 for the limit so the frontend doesn't show a limit banner
            return is_allowed, usage.message_count, -1
        else:
            # Enforce free tier limits
            is_allowed = usage.message_count < FREE_DAILY_AI_LIMIT
            return is_allowed, usage.message_count, FREE_DAILY_AI_LIMIT
    except Exception as e:
        print(f"[AI Limit Warning - Legacy Chat] {e}")
        try:
            db.rollback()
        except Exception:
            pass
        return True, 0, FREE_DAILY_AI_LIMIT


def _increment_ai_usage(db: Session, user_id: int):
    """Increment today's AI message count for the user."""
    try:
        today = date.today()
        usage = db.query(models.AIUsage).filter(
            models.AIUsage.user_id == user_id,
            models.AIUsage.usage_date == today
        ).first()
        
        if usage:
            usage.message_count += 1
        else:
            usage = models.AIUsage(user_id=user_id, usage_date=today, message_count=1)
            db.add(usage)
        db.commit()
    except Exception as e:
        print(f"[AI Usage Increment Warning - Legacy Chat] {e}")
        try:
            db.rollback()
        except Exception:
            pass


@router.get("/ai-usage", response_model=schemas.AIUsageResponse)
def get_ai_usage(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    """Returns the current user's AI usage for today."""
    is_allowed, used, limit = _check_ai_limit(db, current_user)
    return schemas.AIUsageResponse(
        messages_used=used,
        daily_limit=limit if limit > 0 else 999,
        is_limited=limit > 0
    )


@router.post("/chat")
def chat_with_study_buddy(
    request: Request,
    payload: schemas.ChatRequest, 
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    try:
        # Check AI usage limits for free users
        is_allowed, messages_used, daily_limit = _check_ai_limit(db, current_user)
        if not is_allowed:
            raise HTTPException(
                status_code=429,
                detail=f"You've used all {daily_limit} free AI messages for today. Upgrade to Pro for unlimited access!"
            )

        start_time = time.time()

        # 1. Fetch the most recent 20 messages between this student and the AI from PostgreSQL
        past_messages = list(reversed(
            db.query(models.ChatMessage)
              .filter(models.ChatMessage.user_id == current_user.id)
              .order_by(models.ChatMessage.timestamp.desc())
              .limit(20)
              .all()
        ))
        
        # 2. Extract question text
        question_text = payload.question if hasattr(payload, 'question') else payload.message
        
        # 3. Fetch lesson context (live workspace context + DB lesson fallback)
        context_chunks = []
        lesson_topic = None
        lc = getattr(payload, 'lesson_context', None) or {}
        if lc:
            lang = lc.get("language") or "python"
            ws_parts = ["--- CURRENT LIVE WORKSPACE CONTEXT ---"]
            if payload.course:
                ws_parts.append(f"Course: {payload.course} ({payload.level}, {payload.track})")
            if lc.get("lesson_title") or lc.get("lesson_index"):
                lesson_topic = lc.get("lesson_title")
                ws_parts.append(f"Current Lesson: {lc.get('lesson_index', '')} — {lc.get('lesson_title', '')}".strip(" —"))
            if lc.get("lesson_instructions"):
                ws_parts.append(f"\n[EXERCISE INSTRUCTIONS]\n{str(lc['lesson_instructions'])[:2500]}")
            if lc.get("lesson_theory"):
                ws_parts.append(f"\n[LESSON THEORY SUMMARY]\n{str(lc['lesson_theory'])[:2000]}")
            if lc.get("student_code") is not None and str(lc.get("student_code")).strip():
                ws_parts.append(f"\n[STUDENT'S CURRENT CODE IN EDITOR]\n```{lang}\n{str(lc['student_code'])[:3000]}\n```")
            if lc.get("terminal_output") is not None and str(lc.get("terminal_output")).strip():
                ws_parts.append(f"\n[LATEST TERMINAL OUTPUT / ERROR]\n```\n{str(lc['terminal_output'])[:1500]}\n```")
            ws_parts.append("--------------------------------------")
            context_chunks.append("\n".join(ws_parts))

        if getattr(payload, 'lesson_id', None):
            lesson = db.query(models.Lesson).filter(models.Lesson.id == payload.lesson_id).first()
            if lesson:
                context_chunks.append(f"CURRENT LESSON CONTEXT:\nTitle: {lesson.title}\nContent: {lesson.content}\nExpected Output: {lesson.expected_output or 'N/A'}")
                lesson_topic = lesson_topic or lesson.title

        # 3.5 (Phase 2): Retrieve student memory context
        # This injects what the AI knows about the student into the context
        try:
            student_context = StudentModelService.get_context_for_ai(
                db, current_user.id, topic=lesson_topic or payload.course
            )
            if student_context:
                context_chunks.append(student_context)
        except Exception as mem_err:
            # Memory system failure should never break the chat
            print(f"[Memory] Non-critical error retrieving student context: {mem_err}")

        # 4. Run your LangChain engine passing the database history AND lesson context
        answer = ask_gemini(
            question=question_text, 
            context_chunks=context_chunks, 
            chat_history=past_messages
        )

        latency_ms = int((time.time() - start_time) * 1000)
        
        # 5. Save the student's input question to PostgreSQL
        student_msg = models.ChatMessage(user_id=current_user.id, role="user", content=question_text)
        db.add(student_msg)

        # 6. Save Gemini's answer to PostgreSQL right next to it
        ai_msg = models.ChatMessage(user_id=current_user.id, role="model", content=answer)
        db.add(ai_msg)
        
        # 7. Increment AI usage counter
        _increment_ai_usage(db, current_user.id)
        
        db.commit()

        # 8 (Phase 2): Update student model with this interaction
        # This analyzes the interaction and records relevant memories
        try:
            StudentModelService.update_after_chat(
                db=db,
                user_id=current_user.id,
                topic=lesson_topic or payload.course,
                course_name=payload.course,
                user_message=question_text,
                ai_response=answer,
            )
            # Log the structured interaction
            MemoryService.log_interaction(
                db=db,
                user_id=current_user.id,
                interaction_type="chat",
                user_message=question_text,
                ai_response=answer,
                topic=lesson_topic,
                course_name=payload.course,
                latency_ms=latency_ms,
            )
        except Exception as mem_err:
            # Memory system failure should never break the chat
            print(f"[Memory] Non-critical error updating student model: {mem_err}")
        
        # Calculate remaining messages
        remaining = (daily_limit - messages_used - 1) if daily_limit > 0 else -1
        
        return {
            "answer": answer,
            "sources_used": [],
            "remaining_messages": remaining,
            "daily_limit": daily_limit
        }
        
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Brain Error: {str(e)}")

@router.post("/ask-ai/")
def evaluate_user_answer(request: Request, chat: schemas.ChatRequest): 
    try:
        system_prompt = f"""You are Mabel, a senior software engineering instructor at Mabel Academy - a coding school for Nigerian developers.
        You are teaching a {chat.level} student who wants to master {chat.track}.
        Current course: {chat.course}.
        Be encouraging, concise, and use Nigerian examples when helpful (Lagos, Naira, jollof rice, etc).
        Never give full solutions unless grading - give hints, ask questions, guide thinking.
        Format code with proper markdown code blocks."""

        ai_reply = ask_gemini(chat.message, context_chunks=[], system_prompt_override=system_prompt)
        return {"reply": ai_reply}

    except Exception as e:
        return {"reply": f"System Error: Could not connect to the model. Details: {str(e)}"}


@router.post("/review-code/")
def review_code(
    payload: CodeReviewRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    """
    Acts as a Senior Engineer to review student code from the Sandbox.
    """
    try:
        # Check limits
        is_allowed, messages_used, daily_limit = _check_ai_limit(db, current_user)
        if not is_allowed:
            raise HTTPException(
                status_code=429,
                detail="You've used all free AI Code Reviews for today. Upgrade to Pro for unlimited reviews!"
            )

        system_prompt = (
            f"You are a strict but encouraging Senior Software Engineer at Digital Era Academy reviewing a junior's {payload.language} code. "
            "Critique their code based on:\n"
            "1. Best Practices & Idiomatic Syntax\n"
            "2. Performance & Efficiency\n"
            "3. Security & Readability\n\n"
            "Provide a score out of 100 at the very top like this: 'Score: XX/100'. "
            "Then, provide concise, actionable feedback with code snippets showing how to improve."
        )

        feedback = ask_gemini(
            question=f"Please review this {payload.language} code:\n\n{payload.code}",
            context_chunks=[],
            system_prompt_override=system_prompt
        )

        _increment_ai_usage(db, current_user.id)
        
        return {"feedback": feedback}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Code Review Failed: {str(e)}")
