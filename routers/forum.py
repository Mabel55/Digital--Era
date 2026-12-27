from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from typing import List
import models, schemas, database, auth

router = APIRouter(
    prefix="/forum",
    tags=["Forum"]
)

# 1. Get all threads for a specific lesson
@router.get("/lesson/{lesson_name}", response_model=List[schemas.ForumThreadResponse])
def get_lesson_threads(lesson_name: str, db: Session = Depends(database.get_db)):
    threads = db.query(models.ForumThread).filter(models.ForumThread.lesson_name == lesson_name).all()
    # We populate the author_name for the thread and its comments
    for t in threads:
        t.author_name = t.user.full_name if t.user else "Anonymous"
        for c in t.comments:
            c.author_name = c.user.full_name if c.user else "Anonymous"
    return threads

# 2. Get global threads
@router.get("/", response_model=List[schemas.ForumThreadResponse])
def get_global_threads(db: Session = Depends(database.get_db)):
    threads = db.query(models.ForumThread).filter(models.ForumThread.lesson_name == "Global").all()
    # We populate the author_name for the thread and its comments
    for t in threads:
        t.author_name = t.user.full_name if t.user else "Anonymous"
        for c in t.comments:
            c.author_name = c.user.full_name if c.user else "Anonymous"
    return threads

# 3. Create a new thread
@router.post("/", response_model=schemas.ForumThreadResponse)
def create_thread(thread: schemas.ForumThreadCreate, db: Session = Depends(database.get_db), current_user: models.User = Depends(auth.get_current_user)):
    db_thread = models.ForumThread(
        title=thread.title,
        lesson_name=thread.lesson_name,
        user_id=current_user.id
    )
    db.add(db_thread)
    db.commit()
    db.refresh(db_thread)
    db_thread.author_name = current_user.full_name
    return db_thread

# 3. Add a comment to a thread
@router.post("/{thread_id}/comments", response_model=schemas.ForumCommentResponse)
def add_comment(thread_id: int, comment: schemas.ForumCommentCreate, db: Session = Depends(database.get_db), current_user: models.User = Depends(auth.get_current_user)):
    # Verify thread exists
    thread = db.query(models.ForumThread).filter(models.ForumThread.id == thread_id).first()
    if not thread:
        raise HTTPException(status_code=404, detail="Thread not found")
        
    db_comment = models.ForumComment(
        thread_id=thread_id,
        user_id=current_user.id,
        content=comment.content
    )
    db.add(db_comment)
    db.commit()
    db.refresh(db_comment)
    db_comment.author_name = current_user.full_name
    return db_comment

# 4. Upvote a comment
@router.post("/comments/{comment_id}/upvote")
def upvote_comment(comment_id: int, db: Session = Depends(database.get_db), current_user: models.User = Depends(auth.get_current_user)):
    comment = db.query(models.ForumComment).filter(models.ForumComment.id == comment_id).first()
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    comment.upvotes = (comment.upvotes or 0) + 1
    db.commit()
    return {"id": comment.id, "upvotes": comment.upvotes}
