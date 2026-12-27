from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session
from database import get_db
import models
import schemas
from auth import hash_password, verify_password, create_access_token, get_current_user
import traceback
from datetime import datetime, timedelta, date
from pydantic import BaseModel
from fastapi import Request
from limiter import limiter
import os

# Load admin emails from environment variable (comma-separated)
ADMIN_EMAILS = [e.strip().lower() for e in os.getenv("ADMIN_EMAILS", "nasaadanna@gmail.com").split(",") if e.strip()]

def _is_admin(user: models.User) -> bool:
    """Check if user has admin privileges via role or environment-configured email list."""
    if not user:
        return False
    role = (getattr(user, "role", None) or "").strip().lower()
    email = (getattr(user, "email", None) or "").strip().lower()
    return role in ["admin", "teacher"] or email in ADMIN_EMAILS


def _create_free_subscription(db: Session, user_id: int):
    """Create a default free subscription for a new user."""
    sub = models.Subscription(user_id=user_id, plan="free", status="active")
    db.add(sub)
    db.commit()


def _track_activity(db: Session, user_id: int, xp: int = 0, lessons: int = 0, challenges: int = 0):
    """Track daily user activity for real analytics charts."""
    today = date.today()
    activity = db.query(models.UserActivity).filter(
        models.UserActivity.user_id == user_id,
        models.UserActivity.activity_date == today
    ).first()
    
    if not activity:
        activity = models.UserActivity(user_id=user_id, activity_date=today)
        db.add(activity)
    
    activity.xp_earned += xp
    activity.lessons_completed += lessons
    activity.challenges_completed += challenges
    db.commit()


def _create_notification(db: Session, user_id: int, type: str, title: str, message: str, action_url: str = None):
    """Create an in-app notification."""
    notif = models.Notification(
        user_id=user_id,
        type=type,
        title=title,
        message=message,
        action_url=action_url
    )
    db.add(notif)
    db.commit()


router = APIRouter(prefix="/users", tags=["Users & Auth"])

@router.post("/signup")
def register_user(request: Request, user: schemas.UserCreate, db: Session = Depends(get_db)):
    try:
        # 1. Check if the email is already in PostgreSQL
        existing_user = db.query(models.User).filter(models.User.email.ilike(user.email)).first()
        if existing_user:
            raise HTTPException(status_code=400, detail="Email already registered")
        
        # 2. Hash the password and save the new user to the database
        hashed_pw = hash_password(user.password)
        new_user = models.User(email=user.email, hashed_password=hashed_pw, full_name=user.full_name, role=user.role)
        
        db.add(new_user)
        db.commit()
        db.refresh(new_user)
        
        # 3. Auto-create a free subscription for the new user (or apply referral)
        _create_free_subscription(db, new_user.id)
        
        # 4. Create welcome notification
        _create_notification(db, new_user.id, "system", "Welcome to Digital Era! 🎉", 
                           "Start your coding journey with our interactive courses.", "/dashboard")
        
        # 5. Handle Referral Code
        if hasattr(user, 'referral_code') and user.referral_code:
            try:
                referrer_id = int(user.referral_code)
                referrer_sub = db.query(models.Subscription).filter(models.Subscription.user_id == referrer_id).first()
                new_user_sub = db.query(models.Subscription).filter(models.Subscription.user_id == new_user.id).first()
                
                if referrer_sub and new_user_sub:
                    now = datetime.utcnow()
                    # Upgrade referrer
                    if not referrer_sub.current_period_end or referrer_sub.current_period_end < now:
                        referrer_sub.current_period_end = now + timedelta(days=30)
                    else:
                        referrer_sub.current_period_end += timedelta(days=30)
                    referrer_sub.plan = "pro"
                    referrer_sub.status = "trialing"
                    
                    # Upgrade new user
                    new_user_sub.plan = "pro"
                    new_user_sub.status = "trialing"
                    new_user_sub.current_period_end = now + timedelta(days=30)
                    
                    # Notify referrer
                    _create_notification(db, referrer_id, "achievement", "Referral Bonus! 🎁",
                                       f"{new_user.full_name or new_user.email} joined using your code. You got 30 days free Pro!", "/profile")
                    
                    db.commit()
            except ValueError:
                pass # Invalid referral code format, ignore
        
        return {"message": "User created successfully in PostgreSQL!", "email": new_user.email}
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        print("SIGNUP CRASH", traceback.format_exc())
        raise HTTPException(status_code=400, detail=f"DB_CRASH: {str(e)}")

@router.post("/login")
def login(request: Request, form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    try:
        user = db.query(models.User).filter(models.User.email.ilike(form_data.username)).first()
        if not user or not verify_password(form_data.password, user.hashed_password):
            raise HTTPException(status_code=400, detail="Incorrect username or password")
        if not user.is_active:
            raise HTTPException(status_code=403, detail="Your account has been blocked.")
        
        # Gamification: Streak Calculation
        now = datetime.utcnow()
        if user.last_login:
            # If logged in yesterday, increment streak
            if (now.date() - user.last_login.date()).days == 1:
                user.streak += 1
                # Track longest streak
                if user.streak > (user.longest_streak or 0):
                    user.longest_streak = user.streak
                # Notify on streak milestones
                if user.streak in [3, 7, 14, 30, 60, 100]:
                    _create_notification(db, user.id, "streak", f"🔥 {user.streak}-Day Streak!",
                                       f"You've been coding for {user.streak} days straight! Keep it up!", "/profile")
            # If missed a day, reset streak
            elif (now.date() - user.last_login.date()).days > 1:
                user.streak = 1
        else:
            user.streak = 1
        
        user.last_login = now
        if user.email and user.email.strip().lower() in ADMIN_EMAILS and user.role != "admin":
            user.role = "admin"
        db.commit()
        
        access_token = create_access_token(data={"sub": user.email})
        return {"access_token": access_token, "token_type": "bearer"}

    except HTTPException:
        raise
    except Exception as e:
        error_details = traceback.format_exc()
        print("LOGIN CRASH:", error_details) 
        raise HTTPException(status_code=500, detail=f"LOGIN ERROR: {str(e)}")

@router.get("/leaderboard", response_model=list[schemas.UserResponse])
def get_leaderboard(period: str = "all", db: Session = Depends(get_db)):
    """Get leaderboard with optional time period filter."""
    query = db.query(models.User)
    
    if period == "week":
        week_ago = datetime.utcnow() - timedelta(days=7)
        query = query.filter(models.User.last_login >= week_ago)
    elif period == "month":
        month_ago = datetime.utcnow() - timedelta(days=30)
        query = query.filter(models.User.last_login >= month_ago)
    
    return query.order_by(models.User.xp.desc()).limit(100).all()

@router.post("/")
def create_user(user: schemas.UserCreate, db: Session = Depends(get_db)):
    try:
        # Check if user exists
        db_user = db.query(models.User).filter(models.User.email.ilike(user.email)).first()
        if db_user:
            raise HTTPException(status_code=400, detail="Email already registered")
        
        # Create new user
        hashed_pw = hash_password(user.password)
        new_user = models.User(
            email=user.email, 
            hashed_password=hashed_pw, 
            full_name=user.full_name, 
            role=user.role
        )
        db.add(new_user)
        db.commit()
        db.refresh(new_user)
        
        # Auto-create a free subscription
        _create_free_subscription(db, new_user.id)
        
        return new_user

    except Exception as e:
        error_details = traceback.format_exc()
        print("BACKEND CRASH:", error_details) 
        raise HTTPException(status_code=500, detail=f"PYTHON ERROR: {str(e)}")

@router.get("/me", response_model=schemas.UserResponse)
def read_users_me(current_user: models.User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        # Ensure user has a subscription record (handles users created before monetization)
        if not current_user.subscription:
            try:
                _create_free_subscription(db, current_user.id)
            except Exception as e:
                db.rollback()
                print(f"[Warning] Failed to auto-create subscription: {e}")

        # Auto-promote designated admin emails to admin role
        if current_user.email and current_user.email.strip().lower() in ADMIN_EMAILS and current_user.role != "admin":
            current_user.role = "admin"
            db.commit()
            db.refresh(current_user)
        return current_user
    except Exception as e:
        print(f"[Error in read_users_me]: {e}")
        return current_user

# ─── REAL PROFILE EDIT (replaces the mocked save) ───
@router.put("/me", response_model=schemas.UserResponse)
def update_profile(
    payload: schemas.UserProfileUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    """Update user profile — no longer mocked!"""
    update_data = payload.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        if hasattr(current_user, field):
            setattr(current_user, field, value)
    db.commit()
    db.refresh(current_user)
    return current_user

# ─── REAL ACTIVITY DATA (replaces mock chart) ───
@router.get("/me/activity", response_model=list[schemas.UserActivityResponse])
def get_user_activity(
    days: int = 30,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    """Returns real XP activity data for the last N days."""
    since = date.today() - timedelta(days=days)
    activities = db.query(models.UserActivity).filter(
        models.UserActivity.user_id == current_user.id,
        models.UserActivity.activity_date >= since
    ).order_by(models.UserActivity.activity_date.asc()).all()
    return activities

# ─── COURSE COMPLETIONS ───
class CompleteCourseRequest(BaseModel):
    course_name: str
    total_lessons: int | None = 1
    score_percent: float | None = 100.0

@router.get("/me/completions", response_model=list[schemas.CourseCompletionResponse])
def get_user_completions(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    """Returns all completed courses for the user, syncing any completed courses from progress."""
    # Ensure any course marked completed in progress dictionary is in CourseCompletion
    if current_user.progress and isinstance(current_user.progress, dict):
        for c_name, c_data in current_user.progress.items():
            if isinstance(c_data, dict) and c_data.get("is_completed"):
                existing = db.query(models.CourseCompletion).filter(
                    models.CourseCompletion.user_id == current_user.id,
                    models.CourseCompletion.course_name == c_name
                ).first()
                if not existing:
                    new_comp = models.CourseCompletion(
                        user_id=current_user.id,
                        course_name=c_name,
                        total_lessons=c_data.get("completed_lessons", 1),
                        score_percent=100.0
                    )
                    db.add(new_comp)
        try:
            db.commit()
        except Exception:
            db.rollback()

    return db.query(models.CourseCompletion).filter(
        models.CourseCompletion.user_id == current_user.id
    ).order_by(models.CourseCompletion.completed_at.desc()).all()

@router.post("/me/complete-course")
def record_course_completion(
    payload: CompleteCourseRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    """Marks a course as completed, records official CourseCompletion, and awards completion XP."""
    existing = db.query(models.CourseCompletion).filter(
        models.CourseCompletion.user_id == current_user.id,
        models.CourseCompletion.course_name == payload.course_name
    ).first()

    xp_awarded = 0
    if not existing:
        new_comp = models.CourseCompletion(
            user_id=current_user.id,
            course_name=payload.course_name,
            total_lessons=payload.total_lessons or 1,
            score_percent=payload.score_percent or 100.0
        )
        db.add(new_comp)
        
        # Award completion bonus XP
        xp_awarded = 50
        current_user.xp += xp_awarded
        current_user.level = models.calculate_level(current_user.xp)
        
        # Create completion notification
        _create_notification(
            db,
            current_user.id,
            "certificate",
            f"🎓 Certificate Earned: {payload.course_name}",
            "Congratulations! You completed the course. View and download your official certificate anytime.",
            "/profile"
        )
        _track_activity(db, current_user.id, xp=xp_awarded, lessons=0)

    # Sync into user.progress
    progress = dict(current_user.progress) if current_user.progress else {}
    if payload.course_name not in progress:
        progress[payload.course_name] = {"completed_lessons": payload.total_lessons or 1, "is_completed": True}
    else:
        progress[payload.course_name]["is_completed"] = True
        if payload.total_lessons:
            progress[payload.course_name]["completed_lessons"] = max(
                progress[payload.course_name].get("completed_lessons", 0),
                payload.total_lessons
            )
    current_user.progress = progress

    db.commit()
    db.refresh(current_user)

    return {
        "status": "success",
        "course_name": payload.course_name,
        "is_new_completion": existing is None,
        "xp_awarded": xp_awarded,
        "total_xp": current_user.xp,
        "level": current_user.level
    }

@router.get("/me/resume")
def generate_tech_resume(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    """Generates an ATS-friendly markdown tech resume using Gemini."""
    from ai_brain import ask_gemini
    
    completions = db.query(models.CourseCompletion).filter(
        models.CourseCompletion.user_id == current_user.id
    ).order_by(models.CourseCompletion.completed_at.desc()).all()
    
    if not completions:
        return {"resume_markdown": "# ⚠️ No Courses Completed Yet\n\nComplete at least one course on Digital Era to generate your tech resume!"}

    course_list = "\\n".join([f"- {c.course_name} (Completed on {c.completed_at.strftime('%Y-%m-%d')})" for c in completions])
    
    system_prompt = (
        "You are an expert tech recruiter and resume writer. Based on the user's profile and completed courses, "
        "generate a highly professional, ATS-friendly markdown resume. Do not include any chatty conversational text, "
        "ONLY output the raw markdown resume."
    )
    
    user_info = f"""
    Name: {current_user.full_name or 'Tech Professional'}
    Email: {current_user.email}
    Bio: {current_user.bio or 'A passionate tech learner at Digital Era Academy.'}
    GitHub: {current_user.github_url or 'N/A'}
    LinkedIn: {current_user.linkedin_url or 'N/A'}
    Country: {current_user.country or 'N/A'}
    
    Completed Digital Era Courses:
    {course_list}
    """
    
    try:
        resume_markdown = ask_gemini(
            question="Please generate a professional Markdown tech resume using the following data:\n" + user_info,
            system_prompt_override=system_prompt
        )
        return {"resume_markdown": resume_markdown}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to generate resume: {str(e)}")

# ─── NOTIFICATIONS ───
@router.get("/notifications", response_model=list[schemas.NotificationResponse])
def get_notifications(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    """Returns user's notifications, newest first."""
    return db.query(models.Notification).filter(
        models.Notification.user_id == current_user.id
    ).order_by(models.Notification.created_at.desc()).limit(50).all()

@router.get("/notifications/unread-count")
def get_unread_count(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    count = db.query(models.Notification).filter(
        models.Notification.user_id == current_user.id,
        models.Notification.is_read == False
    ).count()
    return {"count": count}

@router.post("/notifications/read-all")
def mark_all_read(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    db.query(models.Notification).filter(
        models.Notification.user_id == current_user.id,
        models.Notification.is_read == False
    ).update({"is_read": True})
    db.commit()
    return {"message": "All notifications marked as read"}

@router.post("/notifications/{notif_id}/read")
def mark_read(
    notif_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    notif = db.query(models.Notification).filter(
        models.Notification.id == notif_id,
        models.Notification.user_id == current_user.id
    ).first()
    if notif:
        notif.is_read = True
        db.commit()
    return {"message": "Marked as read"}


class ProgressUpdate(BaseModel):
    course_name: str
    lesson_index: int | None = None
    lesson_id: int | None = None
    total_lessons: int | None = None
    is_completed: bool | None = None

@router.post("/me/progress", response_model=schemas.UserResponse)
def update_progress(payload: ProgressUpdate, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    xp_to_add = 10
    
    progress = dict(current_user.progress) if current_user.progress else {}
    if payload.course_name not in progress:
        progress[payload.course_name] = {"completed_lessons": 0, "completed_lesson_ids": []}
        
    current_completed = progress[payload.course_name].get("completed_lessons", 0)
    completed_ids = progress[payload.course_name].get("completed_lesson_ids", [])
    
    awarded_xp = False

    # 1. Legacy Static Course tracking (lesson_index)
    if payload.lesson_index is not None:
        if payload.lesson_index >= current_completed:
            progress[payload.course_name]["completed_lessons"] = payload.lesson_index + 1
            awarded_xp = True

    # 2. Dynamic DB Course tracking (lesson_id)
    if payload.lesson_id is not None:
        if payload.lesson_id not in completed_ids:
            completed_ids.append(payload.lesson_id)
            progress[payload.course_name]["completed_lesson_ids"] = completed_ids
            awarded_xp = True
            
    # Auto-detect completion
    is_course_finished = payload.is_completed or (
        payload.total_lessons is not None and 
        payload.lesson_index is not None and 
        (payload.lesson_index + 1) >= payload.total_lessons
    )
    if is_course_finished:
        progress[payload.course_name]["is_completed"] = True
        existing_comp = db.query(models.CourseCompletion).filter(
            models.CourseCompletion.user_id == current_user.id,
            models.CourseCompletion.course_name == payload.course_name
        ).first()
        if not existing_comp:
            new_comp = models.CourseCompletion(
                user_id=current_user.id,
                course_name=payload.course_name,
                total_lessons=payload.total_lessons or (payload.lesson_index + 1 if payload.lesson_index is not None else 1),
                score_percent=100.0
            )
            db.add(new_comp)
            _create_notification(
                db,
                current_user.id,
                "certificate",
                f"🎓 Certificate Earned: {payload.course_name}",
                "Congratulations! You completed the course and unlocked your official certificate.",
                "/profile"
            )
            
    if awarded_xp:
        current_user.xp += xp_to_add
        
        # Use centralized level calculation
        current_user.level = models.calculate_level(current_user.xp)
        
        # Track real activity
        _track_activity(db, current_user.id, xp=xp_to_add, lessons=1)
        
        # XP milestone notifications
        milestones = [100, 250, 500, 1000, 2500, 5000]
        for milestone in milestones:
            if current_user.xp >= milestone and (current_user.xp - xp_to_add) < milestone:
                _create_notification(db, current_user.id, "achievement", 
                                   f"🏆 {milestone} XP Milestone!", 
                                   f"You've earned {milestone} XP! You're now level: {current_user.level}", "/profile")
    
    # Track "Continue Learning" state
    current_user.last_active_course = payload.course_name
    if payload.lesson_index is not None:
        current_user.last_active_lesson_idx = payload.lesson_index
            
    # Assign progress dict back since SQLAlchemy JSON mutations aren't always tracked
    current_user.progress = progress
    db.commit()
    db.refresh(current_user)
    
    return current_user

# ─── LEARNING GOALS ───
@router.get("/me/goals", response_model=list[schemas.LearningGoalResponse])
def get_learning_goals(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    return db.query(models.LearningGoal).filter(
        models.LearningGoal.user_id == current_user.id
    ).order_by(models.LearningGoal.week_start.desc()).limit(12).all()

@router.get("/me/goals/current", response_model=schemas.LearningGoalResponse)
def get_current_goal(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    """Get or create this week's learning goal."""
    today = date.today()
    week_start = today - timedelta(days=today.weekday())
    
    goal = db.query(models.LearningGoal).filter(
        models.LearningGoal.user_id == current_user.id,
        models.LearningGoal.week_start == week_start
    ).first()
    
    if not goal:
        goal = models.LearningGoal(
            user_id=current_user.id,
            week_start=week_start,
            target_days=current_user.weekly_goal_days or 5,
            target_xp=50
        )
        db.add(goal)
        db.commit()
        db.refresh(goal)
    
    return goal

# ─── SEARCH ───
@router.get("/search")
def search_platform(q: str, db: Session = Depends(get_db)):
    """Search across courses, lessons, and tracks."""
    if not q or len(q) < 2:
        return {"results": []}
    
    results = []
    search_term = f"%{q}%"
    
    # Search courses in DB
    courses = db.query(models.Course).filter(
        models.Course.name.ilike(search_term)
    ).limit(10).all()
    
    for c in courses:
        results.append({
            "type": "course",
            "name": c.name,
            "description": c.description,
            "track": c.track,
            "level": c.level
        })
    
    # Search lessons in DB
    lessons = db.query(models.Lesson).filter(
        models.Lesson.title.ilike(search_term)
    ).limit(10).all()
    
    for l in lessons:
        results.append({
            "type": "lesson",
            "name": l.title,
            "description": l.content[:100] if l.content else None,
            "track": None,
            "level": None
        })
    
    return {"results": results}

# ─── COURSE REVIEWS ───
@router.post("/reviews", response_model=schemas.CourseReviewResponse)
def create_review(
    review: schemas.CourseReviewCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    # Check if user already reviewed this course
    existing = db.query(models.CourseReview).filter(
        models.CourseReview.user_id == current_user.id,
        models.CourseReview.course_name == review.course_name
    ).first()
    
    if existing:
        # Update existing review
        existing.rating = review.rating
        existing.review_text = review.review_text
        db.commit()
        db.refresh(existing)
        existing.author_name = current_user.full_name
        return existing
    
    db_review = models.CourseReview(
        user_id=current_user.id,
        course_name=review.course_name,
        rating=review.rating,
        review_text=review.review_text
    )
    db.add(db_review)
    db.commit()
    db.refresh(db_review)
    db_review.author_name = current_user.full_name
    return db_review

@router.get("/reviews/{course_name}", response_model=list[schemas.CourseReviewResponse])
def get_reviews(course_name: str, db: Session = Depends(get_db)):
    reviews = db.query(models.CourseReview).filter(
        models.CourseReview.course_name == course_name
    ).order_by(models.CourseReview.created_at.desc()).all()
    
    for r in reviews:
        user = db.query(models.User).filter(models.User.id == r.user_id).first()
        r.author_name = user.full_name if user else "Anonymous"
    
    return reviews


@router.post("/reset-password")
def reset_password(payload: schemas.UserResetPassword, db: Session = Depends(get_db)):
    try:
        user = db.query(models.User).filter(models.User.email.ilike(payload.email)).first()
        if not user:
            raise HTTPException(status_code=404, detail="User not found")
        if not user.is_active:
            raise HTTPException(status_code=403, detail="User account is blocked or inactive")
        
        # Security: Verify old password before allowing reset
        if not verify_password(payload.old_password, user.hashed_password):
            raise HTTPException(status_code=400, detail="Current password is incorrect")
        
        hashed_pw = hash_password(payload.new_password)
        user.hashed_password = hashed_pw
        db.commit()
        return {"message": "Password reset successfully"}
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        print("RESET PASSWORD CRASH:", traceback.format_exc())
        raise HTTPException(status_code=500, detail=f"ERROR: {str(e)}")

@router.get("/admin/analytics")
def get_admin_analytics(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    if not _is_admin(current_user):
        raise HTTPException(status_code=403, detail="Not authorized")
    
    from sqlalchemy import func
    today = date.today()
    
    total_users = db.query(models.User).count()
    
    # Calculate MRR (Monthly users * $9.99 + Yearly users * ($79/12))
    monthly_subs = db.query(models.Subscription).filter(
        models.Subscription.plan == "pro_monthly", 
        models.Subscription.status.in_(["active", "trialing"])
    ).count()
    
    yearly_subs = db.query(models.Subscription).filter(
        models.Subscription.plan == "pro_yearly",
        models.Subscription.status.in_(["active", "trialing"])
    ).count()
    
    mrr = (monthly_subs * 9.99) + (yearly_subs * (79.00 / 12))
    
    # AI Messages Today
    ai_msgs_today = db.query(func.sum(models.AIUsage.message_count)).filter(
        models.AIUsage.usage_date == today
    ).scalar() or 0
    
    # Active Pro Users
    active_pro = monthly_subs + yearly_subs
    
    # New users this week
    week_ago = datetime.utcnow() - timedelta(days=7)
    new_users_week = db.query(models.User).filter(
        models.User.created_at >= week_ago
    ).count()
    
    # Course completions today
    completions_today = db.query(models.CourseCompletion).filter(
        models.CourseCompletion.completed_at >= datetime.combine(today, datetime.min.time())
    ).count()
    
    return {
        "total_users": total_users,
        "mrr": round(mrr, 2),
        "ai_messages_today": int(ai_msgs_today),
        "active_pro_users": active_pro,
        "new_users_week": new_users_week,
        "completions_today": completions_today
    }

# ─── NEW ADMIN CONTROL ENDPOINTS ───

@router.post("/admin/users/{user_id}/grant-pro")
def grant_pro_access(
    user_id: int, 
    payload: schemas.GrantAccessRequest,
    db: Session = Depends(get_db), 
    current_user: models.User = Depends(get_current_user)
):
    """Grant a user specific access."""
    if not _is_admin(current_user):
        raise HTTPException(status_code=403, detail="Not authorized")
    
    user_to_upgrade = db.query(models.User).filter(models.User.id == user_id).first()
    if not user_to_upgrade:
        raise HTTPException(status_code=404, detail="User not found")
        
    sub = db.query(models.Subscription).filter(models.Subscription.user_id == user_id).first()
    if not sub:
        sub = models.Subscription(user_id=user_id, plan="free", status="active", access_grants={})
        db.add(sub)
        db.flush()

    from sqlalchemy.orm.attributes import flag_modified
    from dateutil.relativedelta import relativedelta
    from datetime import datetime
    
    expiration = None
    if payload.duration_months:
        expiration = datetime.utcnow() + relativedelta(months=payload.duration_months)

    if payload.access_type == "full_pro":
        sub.plan = "pro_lifetime" if not payload.duration_months else "pro_monthly"
        sub.status = "active"
        sub.current_period_end = expiration
    else:
        # Validate target name for track/course
        if payload.access_type in ["track", "course"] and not payload.target_name:
            raise HTTPException(status_code=400, detail=f"Please specify a target {payload.access_type} name.")

        import json
        raw_grants = getattr(sub, 'access_grants', None)
        if isinstance(raw_grants, str):
            try:
                new_grants = json.loads(raw_grants)
            except Exception:
                new_grants = {}
        elif isinstance(raw_grants, dict):
            new_grants = dict(raw_grants)
        else:
            new_grants = {}
        
        key = f"{payload.access_type}:{payload.target_name}"
        new_grants[key] = expiration.isoformat() if expiration else None
        sub.access_grants = new_grants
        sub.status = "active"
        flag_modified(sub, "access_grants")

    try:
        db.commit()
        db.refresh(sub)
    except Exception as commit_err:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database commit error: {str(commit_err)}")

    return {
        "message": f"Successfully granted {payload.access_type} access to {user_to_upgrade.email}",
        "user_id": user_to_upgrade.id,
        "access_type": payload.access_type,
        "target_name": payload.target_name,
        "plan": sub.plan,
        "is_pro": sub.is_pro,
        "has_grants": sub.has_grants,
        "access_grants": sub.access_grants
    }

@router.post("/admin/grant-pro-by-email")
def grant_pro_access_by_email(
    payload: schemas.GrantAccessByEmailRequest,
    db: Session = Depends(get_db), 
    current_user: models.User = Depends(get_current_user)
):
    """Grant a user specific access by email address."""
    if not _is_admin(current_user):
        raise HTTPException(status_code=403, detail="Not authorized")
    
    clean_email = (payload.email or "").strip().lower()
    if not clean_email:
        raise HTTPException(status_code=400, detail="Email is required")
        
    user_to_upgrade = db.query(models.User).filter(models.User.email.ilike(clean_email)).first()
    if not user_to_upgrade:
        raise HTTPException(status_code=404, detail=f"User with email '{clean_email}' not found. Please ask them to register first.")
        
    sub = db.query(models.Subscription).filter(models.Subscription.user_id == user_to_upgrade.id).first()
    if not sub:
        sub = models.Subscription(user_id=user_to_upgrade.id, plan="free", status="active", access_grants={})
        db.add(sub)
        db.flush()

    from sqlalchemy.orm.attributes import flag_modified
    from dateutil.relativedelta import relativedelta
    from datetime import datetime
    
    expiration = None
    if payload.duration_months:
        expiration = datetime.utcnow() + relativedelta(months=payload.duration_months)

    if payload.access_type == "full_pro":
        sub.plan = "pro_lifetime" if not payload.duration_months else "pro_monthly"
        sub.status = "active"
        sub.current_period_end = expiration
    else:
        if payload.access_type in ["track", "course"] and not payload.target_name:
            raise HTTPException(status_code=400, detail=f"Please specify a target {payload.access_type} name.")

        import json
        raw_grants = getattr(sub, 'access_grants', None)
        if isinstance(raw_grants, str):
            try:
                new_grants = json.loads(raw_grants)
            except Exception:
                new_grants = {}
        elif isinstance(raw_grants, dict):
            new_grants = dict(raw_grants)
        else:
            new_grants = {}

        key = f"{payload.access_type}:{payload.target_name}"
        new_grants[key] = expiration.isoformat() if expiration else None
        sub.access_grants = new_grants
        sub.status = "active"
        flag_modified(sub, "access_grants")

    try:
        db.commit()
        db.refresh(sub)
    except Exception as commit_err:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Database commit error: {str(commit_err)}")

    return {
        "message": f"Successfully granted {payload.access_type} access to {user_to_upgrade.email}",
        "user_id": user_to_upgrade.id,
        "access_type": payload.access_type,
        "target_name": payload.target_name,
        "plan": sub.plan,
        "is_pro": sub.is_pro,
        "has_grants": sub.has_grants,
        "access_grants": sub.access_grants
    }


@router.post("/admin/users/{user_id}/revoke-access")
def revoke_user_access(
    user_id: int,
    payload: dict = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    """Revoke full Pro or a specific track/course grant from a student."""
    if not _is_admin(current_user):
        raise HTTPException(status_code=403, detail="Not authorized")

    user_target = db.query(models.User).filter(models.User.id == user_id).first()
    if not user_target:
        raise HTTPException(status_code=404, detail="User not found")

    sub = db.query(models.Subscription).filter(models.Subscription.user_id == user_id).first()
    if not sub:
        return {"message": f"{user_target.email} is already on the Free tier."}

    grant_key = (payload or {}).get("grant_key") if isinstance(payload, dict) else None

    if grant_key:
        import json
        from sqlalchemy.orm.attributes import flag_modified
        raw_grants = getattr(sub, 'access_grants', None)
        if isinstance(raw_grants, str):
            try:
                new_grants = json.loads(raw_grants)
            except Exception:
                new_grants = {}
        elif isinstance(raw_grants, dict):
            new_grants = dict(raw_grants)
        else:
            new_grants = {}
        new_grants.pop(grant_key, None)
        sub.access_grants = new_grants
        flag_modified(sub, "access_grants")
    else:
        from sqlalchemy.orm.attributes import flag_modified
        sub.plan = "free"
        sub.status = "active"
        sub.current_period_end = None
        sub.access_grants = {}
        flag_modified(sub, "access_grants")

    db.commit()
    return {"message": f"Successfully revoked access for {user_target.email}"}


@router.post("/admin/grant-pro-batch")
def grant_pro_access_batch(
    payload: dict,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    """Grant Pro, track, or course access to a list of registered student emails."""
    if not _is_admin(current_user):
        raise HTTPException(status_code=403, detail="Not authorized")

    emails = payload.get("emails") or []
    access_type = payload.get("access_type", "full_pro")
    target_name = payload.get("target_name")
    duration_months = payload.get("duration_months")

    if not isinstance(emails, list) or not emails:
        raise HTTPException(status_code=400, detail="Please provide at least one email address.")
    if access_type in ["track", "course"] and not target_name:
        raise HTTPException(status_code=400, detail=f"Please specify a target {access_type} name.")

    from sqlalchemy.orm.attributes import flag_modified
    from dateutil.relativedelta import relativedelta
    import json

    expiration = None
    if duration_months:
        expiration = datetime.utcnow() + relativedelta(months=int(duration_months))

    granted = []
    not_found = []

    for raw_email in emails:
        clean_email = (raw_email or "").strip().lower()
        if not clean_email:
            continue
        student = db.query(models.User).filter(models.User.email.ilike(clean_email)).first()
        if not student:
            not_found.append(clean_email)
            continue

        sub = db.query(models.Subscription).filter(models.Subscription.user_id == student.id).first()
        if not sub:
            sub = models.Subscription(user_id=student.id, plan="free", status="active", access_grants={})
            db.add(sub)
            db.flush()

        if access_type == "full_pro":
            sub.plan = "pro_lifetime" if not duration_months else "pro_monthly"
            sub.status = "active"
            sub.current_period_end = expiration
        else:
            raw_grants = getattr(sub, 'access_grants', None)
            if isinstance(raw_grants, str):
                try:
                    new_grants = json.loads(raw_grants)
                except Exception:
                    new_grants = {}
            elif isinstance(raw_grants, dict):
                new_grants = dict(raw_grants)
            else:
                new_grants = {}
            new_grants[f"{access_type}:{target_name}"] = expiration.isoformat() if expiration else None
            sub.access_grants = new_grants
            sub.status = "active"
            flag_modified(sub, "access_grants")

        granted.append(student.email)

    db.commit()
    msg = f"Granted {access_type} access to {len(granted)} student(s)."
    if not_found:
        msg += f" Not found ({len(not_found)}): {', '.join(not_found[:5])}"
    return {"message": msg, "granted": granted, "not_found": not_found}

@router.post("/admin/users/{user_id}/toggle-block")
def toggle_user_block(user_id: int, db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    """Toggle a user's blocked (is_active) status."""
    if not _is_admin(current_user):
        raise HTTPException(status_code=403, detail="Not authorized")
        
    user_to_toggle = db.query(models.User).filter(models.User.id == user_id).first()
    if not user_to_toggle:
        raise HTTPException(status_code=404, detail="User not found")
        
    if user_to_toggle.id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot block yourself")
        
    user_to_toggle.is_active = not user_to_toggle.is_active
    db.commit()
    
    status_str = "unblocked" if user_to_toggle.is_active else "blocked"
    return {"message": f"User {user_to_toggle.email} is now {status_str}"}

@router.get("/admin/all-students")
@router.get("/")
@router.get("")
def get_all_users_for_admin(db: Session = Depends(get_db), current_user: models.User = Depends(get_current_user)):
    """Return all users with subscription and progress for Admin/Teacher dashboard."""
    if not _is_admin(current_user):
        raise HTTPException(status_code=403, detail="Not authorized")
    
    users = []
    try:
        users = db.query(models.User).order_by(models.User.id.desc()).all()
    except Exception as query_err:
        print(f"[Warning] ORM query for users failed: {query_err}. Attempting self-heal and fallback.")
        try:
            db.rollback()
            # Attempt to add created_at if missing
            from sqlalchemy import text
            db.execute(text("ALTER TABLE users ADD COLUMN created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP"))
            db.commit()
            users = db.query(models.User).order_by(models.User.id.desc()).all()
        except Exception:
            db.rollback()
            try:
                # Raw SQL fallback joining subscriptions so subscription and grants are never lost
                from sqlalchemy import text
                import json
                try:
                    rows = db.execute(text("""
                        SELECT u.id, u.email, u.full_name, u.role, u.is_active, u.xp, u.level, u.streak, u.progress,
                               s.id AS sub_id, s.plan AS sub_plan, s.status AS sub_status, s.current_period_end AS sub_cpe,
                               s.paystack_customer_code AS sub_pcc, s.access_grants AS sub_grants
                        FROM users u
                        LEFT JOIN subscriptions s ON s.user_id = u.id
                        ORDER BY u.id DESC
                    """)).fetchall()
                except Exception:
                    # Fallback if subscriptions table join fails
                    rows = db.execute(text("SELECT id, email, full_name, role, is_active, xp, level, streak, progress FROM users ORDER BY id DESC")).fetchall()

                fallback_result = []
                for r in rows:
                    prog = r[8] or {}
                    if isinstance(prog, str):
                        try:
                            prog = json.loads(prog)
                        except Exception:
                            prog = {}

                    sub_dict = None
                    if len(r) > 9 and r[9] is not None:
                        sub_grants = r[14] if len(r) > 14 else {}
                        if isinstance(sub_grants, str):
                            try:
                                sub_grants = json.loads(sub_grants)
                            except Exception:
                                sub_grants = {}
                        if not isinstance(sub_grants, dict):
                            sub_grants = {}

                        sub_plan = r[10] or "free"
                        sub_status = r[11] or "active"
                        sub_cpe = r[12]
                        is_pro = (sub_plan != "free" and sub_status in ("active", "trialing"))
                        has_grants = len(sub_grants) > 0

                        sub_dict = {
                            "id": r[9],
                            "plan": sub_plan,
                            "status": sub_status,
                            "is_pro": is_pro,
                            "has_grants": has_grants,
                            "current_period_end": sub_cpe.isoformat() if hasattr(sub_cpe, 'isoformat') else str(sub_cpe) if sub_cpe else None,
                            "paystack_customer_code": r[13],
                            "access_grants": sub_grants
                        }

                    fallback_result.append({
                        "id": r[0],
                        "email": r[1] or "",
                        "full_name": r[2] or r[1] or "Student",
                        "role": r[3] or "student",
                        "is_active": True if r[4] is None else bool(r[4]),
                        "xp": r[5] or 0,
                        "level": r[6] or "Beginner",
                        "streak": r[7] or 0,
                        "progress": prog if isinstance(prog, dict) else {},
                        "subscription": sub_dict
                    })
                return fallback_result
            except Exception as final_err:
                print(f"[Error] Fallback query failed: {final_err}")
                return []

    result = []
    import json
    for u in users:
        try:
            sub = getattr(u, 'subscription', None)
            sub_data = None
            if sub:
                grants = getattr(sub, 'access_grants', None) or {}
                if isinstance(grants, str):
                    try:
                        grants = json.loads(grants)
                    except Exception:
                        grants = {}

                is_pro_val = False
                try:
                    is_pro_val = bool(sub.is_pro)
                except Exception:
                    pass

                has_grants_val = False
                try:
                    has_grants_val = bool(sub.has_grants)
                except Exception:
                    pass

                cpe = None
                if getattr(sub, 'current_period_end', None):
                    try:
                        cpe = sub.current_period_end.isoformat()
                    except Exception:
                        cpe = str(sub.current_period_end)

                sub_data = {
                    "id": getattr(sub, 'id', 0),
                    "plan": getattr(sub, 'plan', 'free') or "free",
                    "status": getattr(sub, 'status', 'active') or "active",
                    "is_pro": is_pro_val,
                    "has_grants": has_grants_val,
                    "current_period_end": cpe,
                    "paystack_customer_code": getattr(sub, 'paystack_customer_code', None),
                    "access_grants": grants if isinstance(grants, dict) else {}
                }

            prog = getattr(u, 'progress', None) or {}
            if isinstance(prog, str):
                try:
                    prog = json.loads(prog)
                except Exception:
                    prog = {}

            result.append({
                "id": getattr(u, 'id', 0),
                "email": getattr(u, 'email', '') or "",
                "full_name": getattr(u, 'full_name', '') or getattr(u, 'email', 'Student') or "Student",
                "role": getattr(u, 'role', 'student') or "student",
                "is_active": True if getattr(u, 'is_active', None) is None else bool(u.is_active),
                "xp": getattr(u, 'xp', 0) or 0,
                "level": getattr(u, 'level', 'Beginner') or "Beginner",
                "streak": getattr(u, 'streak', 0) or 0,
                "progress": prog if isinstance(prog, dict) else {},
                "subscription": sub_data
            })
        except Exception as user_err:
            print(f"[Warning] Error serializing user {getattr(u, 'id', 'unknown')}: {user_err}")
            result.append({
                "id": getattr(u, 'id', 0),
                "email": getattr(u, 'email', '') or "Unknown",
                "full_name": getattr(u, 'full_name', '') or getattr(u, 'email', 'Unknown'),
                "role": getattr(u, 'role', 'student'),
                "is_active": getattr(u, 'is_active', True),
                "xp": getattr(u, 'xp', 0) or 0,
                "level": getattr(u, 'level', 'Beginner') or 'Beginner',
                "streak": getattr(u, 'streak', 0) or 0,
                "progress": {},
                "subscription": None
            })
    return result

# ─── HEALTH CHECK ───
@router.get("/health")
def health_check():
    return {"status": "healthy", "timestamp": datetime.utcnow().isoformat()}


# ─── FORGOT PASSWORD FLOW ───
import uuid
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart

def send_reset_email(to_email: str, token: str):
    smtp_server = os.getenv("SMTP_SERVER")
    smtp_port = int(os.getenv("SMTP_PORT", 587))
    smtp_username = os.getenv("SMTP_USERNAME")
    smtp_password = os.getenv("SMTP_PASSWORD")

    if not all([smtp_server, smtp_username, smtp_password]):
        print(f"DEBUG: Missing SMTP credentials. Reset link: http://localhost:5173/reset-password?token={token}")
        return

    base_url = os.getenv("BASE_URL", "http://localhost:5173")
    reset_link = f"{base_url}/reset-password?token={token}"
    
    msg = MIMEMultipart()
    msg['From'] = smtp_username
    msg['To'] = to_email
    msg['Subject'] = "Reset Your Password - Digital Era"
    
    html = f"""
    <html>
      <body style="font-family: Arial, sans-serif; color: #333;">
        <h2>Password Reset Request</h2>
        <p>We received a request to reset your password for Digital Era.</p>
        <p>Click the link below to set a new password:</p>
        <p><a href="{reset_link}" style="background-color: #00e5a0; color: #0d0f14; padding: 10px 20px; text-decoration: none; border-radius: 5px; font-weight: bold;">Reset Password</a></p>
        <p>This link will expire in 1 hour.</p>
        <p>If you didn't request this, you can safely ignore this email.</p>
      </body>
    </html>
    """
    msg.attach(MIMEText(html, 'html'))
    
    try:
        server = smtplib.SMTP(smtp_server, smtp_port)
        server.starttls()
        server.login(smtp_username, smtp_password)
        server.send_message(msg)
        server.quit()
        print(f"Successfully sent reset email to {to_email}")
    except Exception as e:
        print(f"Failed to send email: {e}")
        print(f"DEBUG Reset link: {reset_link}")


@router.post("/forgot-password")
def forgot_password(payload: schemas.ForgotPasswordRequest, db: Session = Depends(get_db)):
    user = db.query(models.User).filter(models.User.email.ilike(payload.email)).first()
    if not user:
        # Prevent email enumeration by always returning success
        return {"message": "If that email exists, a reset link has been sent."}
    
    # Generate token
    token = str(uuid.uuid4())
    expires = datetime.utcnow() + timedelta(hours=1)
    
    reset_token = models.PasswordResetToken(
        user_id=user.id,
        token=token,
        expires_at=expires
    )
    db.add(reset_token)
    db.commit()
    
    send_reset_email(user.email, token)
    return {"message": "If that email exists, a reset link has been sent."}

@router.post("/reset-password-with-token")
def reset_password_with_token(payload: schemas.ResetPasswordTokenRequest, db: Session = Depends(get_db)):
    reset_token = db.query(models.PasswordResetToken).filter(
        models.PasswordResetToken.token == payload.token
    ).first()
    
    if not reset_token:
        raise HTTPException(status_code=400, detail="Invalid or expired token.")
        
    if reset_token.expires_at < datetime.utcnow():
        db.delete(reset_token)
        db.commit()
        raise HTTPException(status_code=400, detail="Invalid or expired token.")
        
    user = db.query(models.User).filter(models.User.id == reset_token.user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")
        
    user.hashed_password = hash_password(payload.new_password)
    db.delete(reset_token)
    db.commit()
    
    return {"message": "Password has been successfully reset."}


@router.get("/certificates/verify/{code}")
def verify_certificate_public(code: str, db: Session = Depends(get_db)):
    """Publicly verify an issued Digital Era certificate by verification code."""
    clean_code = (code or "").strip()
    if not clean_code:
        raise HTTPException(status_code=400, detail="Verification code is required")

    cert = db.query(models.Certificate).filter(
        models.Certificate.verification_code == clean_code
    ).first()
    if not cert:
        raise HTTPException(status_code=404, detail="Certificate not found or invalid verification code.")

    owner = db.query(models.User).filter(models.User.id == cert.user_id).first()
    return {
        "valid": True,
        "verification_code": cert.verification_code,
        "course_name": cert.course_name,
        "student_name": (owner.full_name or owner.email) if owner else "Digital Era Graduate",
        "issued_at": cert.issued_at.isoformat() if cert.issued_at else None,
        "cac_number": "9882413",
    }

