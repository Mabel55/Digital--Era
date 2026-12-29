import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import Editor from '@monaco-editor/react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { Lock, Crown, Trophy, PartyPopper, Home, RotateCcw } from 'lucide-react';
import CertificateModal from './CertificateModal';

const DBWorkspace = () => {
  const { courseId } = useParams();
  const navigate = useNavigate();
  const { token, user, subscription, refreshUser } = useAuth();

  const [course, setCourse] = useState(null);
  const [lessons, setLessons] = useState([]);
  const [currentLessonIdx, setCurrentLessonIdx] = useState(0);
  const [activeTab, setActiveTab] = useState('theory');
  const [code, setCode] = useState('');
  const [terminalOutput, setTerminalOutput] = useState('');
  const [terminalClass, setTerminalClass] = useState('');
  const [isRunning, setIsRunning] = useState(false);
  const [messages, setMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [showStory, setShowStory] = useState(true);
  const [persona, setPersona] = useState('study_buddy');
  const [showCelebration, setShowCelebration] = useState(false);
  const [showCertModal, setShowCertModal] = useState(false);

  // AI Limits State
  const isUserAdmin = user?.role === 'admin' || user?.role === 'teacher' || (user?.email && user.email.toLowerCase() === 'nasaadanna@gmail.com');
  const isPro = Boolean(subscription?.is_pro) || isUserAdmin;
  const [aiUsage, setAiUsage] = useState({ remaining: -1, limit: -1, isLimited: false });

  const chatEndRef = useRef(null);

  useEffect(() => {
    fetchCourseData();
  }, [courseId]);

  const fetchCourseData = async () => {
    try {
      const cRes = await fetch(`/courses/${courseId}`);
      if (cRes.ok) {
        const cData = await cRes.json();
        setCourse(cData);

        const lRes = await fetch(`/courses/${courseId}/lessons`);
        if (lRes.ok) {
          const lData = await lRes.json();
          setLessons(lData);
          if (lData.length > 0) {
            const localSaved = localStorage.getItem(`de_last_db_lesson_${courseId}`);
            const localIdx = localSaved !== null ? parseInt(localSaved, 10) : 0;
            const targetIdx = Math.min(Math.max(0, localIdx), lData.length - 1);
            loadLesson(targetIdx, lData);
          }
        }
      }
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    // Pro and Admin users have unlimited AI Tutor access — never show limit banner
    if (isPro) {
      setAiUsage({ remaining: -1, limit: -1, isLimited: false });
      return;
    }
    const activeToken = token || localStorage.getItem('token');
    if (activeToken && !isPro) {
      fetch('/ai-usage', { headers: { 'Authorization': `Bearer ${activeToken}` } })
        .then(res => res.json())
        .then(data => {
          if (data && data.is_limited) {
            setAiUsage({
              remaining: Math.max(0, data.daily_limit - data.messages_used),
              limit: data.daily_limit,
              isLimited: true
            });
          } else {
            setAiUsage({ remaining: -1, limit: -1, isLimited: false });
          }
        })
        .catch(e => console.error("Failed to fetch AI usage:", e));
    }
  }, [token, isPro]);

  useEffect(() => {
    if (course) {
      const welcomeMsg = { sender: 'ai', text: `Hi ${user?.full_name?.split(' ')?.[0] || 'there'}! I'm your AI Tutor for **${course.title}**. Ask me anything!` };
      setMessages([welcomeMsg]);
      const activeToken = token || localStorage.getItem('token');
      if (activeToken && navigator.onLine) {
        fetch('/api/v2/ai/history?limit=20', {
          headers: { 'Authorization': `Bearer ${activeToken}` }
        })
          .then(r => r.ok ? r.json() : [])
          .then(hist => {
            if (Array.isArray(hist) && hist.length > 0) {
              setMessages([welcomeMsg, ...hist.filter(m => m.text && !m.text.includes('technical issue connecting to my brain'))]);
            }
          })
          .catch(() => { });
      }
    }
  }, [course]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTyping]);

  const loadLesson = (idx, lessonList = lessons) => {
    setCurrentLessonIdx(idx);
    try {
      localStorage.setItem(`de_last_db_lesson_${courseId}`, idx.toString());
    } catch (e) { }
    const lesson = lessonList[idx];
    if (!lesson) return;
    setCode('# Write your code here\n');
    setTerminalOutput('');
    setActiveTab('theory');
    setShowStory(true);
  };

  const handleRunCode = async () => {
    setIsRunning(true);
    setTerminalOutput('Evaluating...');
    setTerminalClass('');
    setHasError(false);

    const lesson = lessons[currentLessonIdx];
    if (!lesson) return;

    const activeToken = token || localStorage.getItem('token');
    try {
      const res = await fetch(`/lessons/${lesson.id}/submit`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${activeToken}`
        },
        body: JSON.stringify({ code })
      });
      const data = await res.json();

      if (!res.ok) {
        setTerminalOutput(`Error: ${data.detail}`);
        setTerminalClass('error');
        setHasError(true);
      } else {
        setTerminalOutput(data.feedback || "No feedback.");
        const codeHasError = !data.passed;
        setTerminalClass(codeHasError ? 'error' : 'success');
        setHasError(codeHasError);

        if (!codeHasError) {
          if (activeToken) {
            try {
              const isLastLesson = currentLessonIdx >= lessons.length - 1;
              const progressRes = await fetch('/users/me/progress', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${activeToken}`
                },
                body: JSON.stringify({
                  course_name: course.title,
                  lesson_id: lesson.id,
                  total_lessons: lessons.length,
                  is_completed: isLastLesson
                })
              });

              if (progressRes.ok) {
                const userData = await progressRes.json();
                setTerminalOutput(prev => prev + `\n\nLesson Passed! +10 XP Awarded! You are now level: ${userData.level}`);
                if (isLastLesson && refreshUser) refreshUser();
              }
            } catch (e) {
              console.error("Failed to update progress", e);
            }
          }
        }
      }
    } catch (err) {
      setTerminalOutput("Execution failed. Server error.");
      setTerminalClass('error');
      setHasError(true);
    } finally {
      setIsRunning(false);
    }
  };

  const handleFinishCourse = async () => {
    const activeToken = token || localStorage.getItem('token');
    if (activeToken) {
      try {
        await fetch('/users/me/complete-course', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${activeToken}`
          },
          body: JSON.stringify({
            course_name: course?.title || `Course #${courseId}`,
            total_lessons: lessons.length
          })
        });
        if (refreshUser) refreshUser();
      } catch (e) {
        console.error("Failed to complete course", e);
      }
    }
    setShowCelebration(true);
  };

  const sendChat = async (e, directMessage = null) => {
    e?.preventDefault();
    const userMsg = directMessage || chatInput;
    if (!userMsg.trim()) return;

    if (aiUsage.isLimited && aiUsage.remaining <= 0 && !isPro) {
      setMessages(prev => [...prev, { sender: 'ai', text: "You've used all your free AI tutor messages for today. Upgrade to Pro for unlimited access!" }]);
      return;
    }

    setMessages(prev => [...prev, { sender: 'user', text: userMsg }]);
    if (!directMessage) setChatInput('');
    setIsTyping(true);

    const currentLesson = lessons[currentLessonIdx];
    const activeToken = token || localStorage.getItem('token');

    try {
      const liveContext = {
        lesson_title: currentLesson?.title || '',
        lesson_index: `Lesson ${currentLessonIdx + 1} of ${lessons.length || 1}`,
        lesson_theory: currentLesson?.content || '',
        lesson_instructions: currentLesson?.content || '',
        student_code: code || '',
        terminal_output: terminalOutput || '',
        language: 'python',
      };
      const res = await fetch(`/api/v2/ai/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${activeToken}`
        },
        body: JSON.stringify({
          message: userMsg,
          course: course?.title || "",
          lesson_id: currentLesson?.id,
          persona: persona,
          level: course?.level || "Beginner",
          track: course?.track || "General",
          lesson_context: liveContext,
        })
      });

      if (res.status === 429) {
        setMessages(prev => [...prev, { sender: 'ai', text: "You've reached your daily AI limit. Please upgrade to Pro." }]);
        setAiUsage(prev => ({ ...prev, remaining: 0 }));
        return;
      }

      const data = await res.json();
      setMessages(prev => [...prev, {
        sender: 'ai',
        text: data.answer || data.response || data.detail || "No response",
        thought_process: data.metadata?.thought_process
      }]);

      // Update remaining messages if provided
      if (data.remaining_messages !== undefined && data.daily_limit !== undefined) {
        setAiUsage({
          remaining: Math.max(0, data.remaining_messages),
          limit: data.daily_limit,
          isLimited: data.daily_limit > 0
        });
      }
    } catch (err) {
      setMessages(prev => [...prev, { sender: 'ai', text: "Sorry, I'm having trouble connecting to my brain right now." }]);
    } finally {
      setIsTyping(false);
    }
  };

  if (!course || lessons.length === 0) {
    return <div style={{ color: 'var(--text)', padding: '20px' }}>Loading Live Course...</div>;
  }

  const lesson = lessons[currentLessonIdx];
  const progressPct = ((currentLessonIdx + 1) / lessons.length) * 100;
  const courseLevel = course.level || 'Beginner';
  const hasCurrentLessonAccess = isPro || (courseLevel === 'Beginner' ? currentLessonIdx < 3 : false);

  return (
    <div id="workspace" className="screen active" style={{ height: '100vh', display: 'flex', flexDirection: 'column' }}>
      <div className="ws-topbar">
        <div className="ws-topbar-left">
          <button className="ws-back-btn" onClick={() => navigate('/')}>
            ← Dashboard
          </button>
          <div className="ws-course-title">{course.title}</div>
          <div className="ws-lesson-nav">
            Lesson {currentLessonIdx + 1} of {lessons.length}
          </div>
        </div>
        <div className="ws-topbar-right">
          {!showStory && hasCurrentLessonAccess && (
            <button className="btn-run" onClick={handleRunCode} disabled={isRunning}>
              ▶ {isRunning ? 'Evaluating...' : 'AI Auto-Grade'}
            </button>
          )}
          {hasCurrentLessonAccess ? (
            <button className="btn-submit" onClick={() => {
              if (currentLessonIdx < lessons.length - 1) {
                loadLesson(currentLessonIdx + 1);
              } else {
                handleFinishCourse();
              }
            }}>
              {currentLessonIdx < lessons.length - 1 ? 'Next Lesson' : 'Finish Course'}
            </button>
          ) : (
            <button
              className="btn-submit"
              onClick={() => navigate('/pricing')}
              style={{ background: 'linear-gradient(135deg, #00e5a0, #00bcd4)', color: '#0d0f14', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Crown size={16} /> Unlock with Pro
            </button>
          )}
        </div>
      </div>
      <div className="progress-strip">
        <div className="progress-strip-fill" style={{ width: `${progressPct}%` }}></div>
      </div>

      {!hasCurrentLessonAccess ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px', background: 'var(--bg)' }}>
          <div style={{ maxWidth: '540px', width: '100%', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '16px', padding: '40px', textAlign: 'center', boxShadow: '0 20px 60px rgba(0,0,0,0.5)' }}>
            <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: 'rgba(239, 68, 68, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
              <Lock size={32} color="var(--accent)" />
            </div>
            <h2 style={{ fontSize: '24px', fontWeight: 'bold', marginBottom: '12px' }}>This Lesson is Locked</h2>
            <p style={{ color: 'var(--text-dim)', fontSize: '15px', lineHeight: '1.6', marginBottom: '24px' }}>
              The first 3 lessons of Beginner courses are free. Upgrade to Digital Era Pro to unlock the full course, interactive practice, auto-grading, and earn your verified certificate.
            </p>
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
              <button
                onClick={() => navigate('/pricing')}
                style={{ padding: '12px 28px', background: 'linear-gradient(135deg, #00e5a0, #00bcd4)', color: '#0d0f14', fontWeight: 'bold', border: 'none', borderRadius: '100px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                <Crown size={18} /> View Pro Plans
              </button>
              <button
                onClick={() => loadLesson(0)}
                style={{ padding: '12px 24px', background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '100px', cursor: 'pointer' }}
              >
                Review Free Lessons
              </button>
            </div>
          </div>
        </div>
      ) : showStory ? (
        <div className="story-mode-container" style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', background: 'var(--bg)', padding: '40px', overflowY: 'auto' }}>
          <div className="story-card" style={{ maxWidth: '800px', width: '100%', background: 'var(--surface)', padding: '60px', borderRadius: '16px', border: '1px solid var(--border)', boxShadow: '0 20px 60px rgba(0,0,0,0.5)', animation: 'slideUp 0.5s ease' }}>
            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: '32px', color: 'var(--accent)', marginBottom: '24px' }}>{lesson.title}</h1>
            <div className="exercise-body story-body" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked(lesson.content || "No content")) }} style={{ fontSize: '16px', lineHeight: '1.8', color: 'var(--text)', marginBottom: '40px' }}></div>
            <button
              onClick={() => setShowStory(false)}
              className="btn-submit"
              style={{ width: '100%', padding: '16px', fontSize: '18px', display: 'flex', justifyContent: 'center', gap: '10px' }}
            >
              💻 I'm Ready to Practice
            </button>
          </div>
        </div>
      ) : (
        <div className="ws-layout">
          {/* Left Panel - Exercise */}
          <div className="ws-exercise">
            <div className="exercise-tabs">
              <div className={`ex-tab ${activeTab === 'theory' ? 'active' : ''}`} onClick={() => setActiveTab('theory')}>Lesson Content</div>
            </div>
            <div className="ex-tab-content">
              <div className="exercise-title">{lesson.title}</div>
              <div className="exercise-body" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked(lesson.content || "No content")) }}></div>
            </div>
          </div>

          {/* Middle Panel - Editor & Terminal */}
          <div className="ws-editor-panel">
            <div className="editor-toolbar">
              <div className="file-tab"><div className="dot"></div> solution.py</div>
            </div>
            <div style={{ flex: 1, minHeight: 0 }}>
              <Editor
                height="100%"
                defaultLanguage="python"
                theme="vs-dark"
                value={code}
                onChange={(value) => setCode(value)}
                options={{ minimap: { enabled: false }, fontSize: 14 }}
              />
            </div>
            <div className="terminal-panel">
              <div className="terminal-header" style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div className="terminal-dot dot-red"></div>
                  <div className="terminal-dot dot-yellow"></div>
                  <div className="terminal-dot dot-green"></div>
                  <span style={{ marginLeft: '8px' }}>AI Feedback Terminal</span>
                </div>
              </div>
              <div id="terminal-output" className={terminalClass}>
                {terminalOutput}
              </div>
            </div>
          </div>

          {/* Right Panel - AI Chat */}
          <div className="ws-chat">
            <div className="chat-header-bar">
              <div className="ai-avatar">🤖</div>
              <div className="ai-info" style={{ display: 'flex', flexDirection: 'column', gap: '4px', width: '100%' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div className="ai-name">Mabel Tutor</div>
                  <select
                    value={persona}
                    onChange={e => setPersona(e.target.value)}
                    style={{ background: 'var(--bg-lighter)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '4px', fontSize: '11px', padding: '2px 4px', marginRight: '10px' }}
                  >
                    <option value="study_buddy">Study Buddy</option>
                    <option value="code_reviewer">Code Reviewer</option>
                  </select>
                </div>
                <div className="ai-status"><div className="status-dot"></div> Online (Context-Aware)</div>
              </div>
            </div>
            <div className="chat-messages">
              {messages.map((msg, i) => (
                <div key={i} className={`chat-msg ${msg.sender}`}>
                  <div className="msg-bubble">
                    {msg.thought_process && (
                      <details style={{ marginBottom: '8px', fontSize: '11px', background: 'rgba(0,0,0,0.1)', padding: '6px', borderRadius: '4px' }}>
                        <summary style={{ cursor: 'pointer', color: 'var(--text-dim)' }}>Thought Process</summary>
                        <div style={{ marginTop: '4px', color: 'var(--text-dim)', whiteSpace: 'pre-wrap' }}>{msg.thought_process}</div>
                      </details>
                    )}
                    <div dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked(msg.text)) }}></div>
                  </div>
                </div>
              ))}
              {isTyping && (
                <div className="chat-msg ai">
                  <div className="msg-bubble typing-indicator">
                    <span></span><span></span><span></span>
                  </div>
                </div>
              )}
              <div ref={chatEndRef}></div>
            </div>

            {/* AI Limits Banner */}
            {aiUsage.isLimited && !isPro && (
              <div style={{
                padding: '8px 12px', fontSize: '12px', textAlign: 'center',
                background: aiUsage.remaining === 0 ? 'rgba(239,68,68,0.1)' : 'rgba(245,158,11,0.1)',
                color: aiUsage.remaining === 0 ? 'var(--danger)' : 'var(--accent3)',
                borderTop: '1px solid var(--border)'
              }}>
                {aiUsage.remaining === 0
                  ? "Daily AI limit reached. Upgrade to Pro for unlimited."
                  : `${aiUsage.remaining} free AI messages remaining today.`
                }
                <span
                  onClick={() => navigate('/pricing')}
                  style={{ fontWeight: 'bold', marginLeft: '6px', cursor: 'pointer', textDecoration: 'underline' }}
                >
                  Upgrade
                </span>
              </div>
            )}

            <form className="chat-input-row" onSubmit={sendChat}>
              <textarea
                className="chat-textarea"
                placeholder={aiUsage.isLimited && aiUsage.remaining === 0 && !isPro ? "Limit reached..." : "Ask for help..."}
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
                disabled={aiUsage.isLimited && aiUsage.remaining === 0 && !isPro}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendChat();
                  }
                }}
              />
              <button
                type="submit"
                className="chat-send-btn"
                disabled={aiUsage.isLimited && aiUsage.remaining === 0 && !isPro}
              >
                ↑
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Course Completion Celebration */}
      {showCelebration && (
        <div
          className="celebration-overlay"
          onClick={() => { setShowCelebration(false); navigate('/'); }}
          role="dialog"
          aria-modal="true"
          aria-label="Course Completed Celebration"
        >
          <div className="celebration-card" onClick={e => e.stopPropagation()}>
            <div className="celebration-emoji"><PartyPopper size={64} color="var(--accent)" /></div>
            <div className="celebration-title">Course Complete!</div>
            <div className="celebration-subtitle">
              Congratulations! You've finished <strong>{course.title}</strong>. Keep the momentum going!
            </div>
            <div className="celebration-actions">
              <button
                className="btn-primary"
                style={{ padding: '12px 28px', borderRadius: '100px', width: 'auto', background: 'linear-gradient(135deg, #00e5a0, #00bcd4)', color: '#0d0f14', fontWeight: 'bold' }}
                onClick={() => { setShowCelebration(false); setShowCertModal(true); }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><Trophy size={18} /> View Certificate</div>
              </button>
              <button
                className="btn-primary"
                style={{ padding: '12px 28px', borderRadius: '100px', width: 'auto' }}
                onClick={() => { setShowCelebration(false); navigate('/'); }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><Home size={18} /> Back to Dashboard</div>
              </button>
              <button
                className="returning-btn"
                style={{ padding: '12px 28px', borderRadius: '100px', width: 'auto' }}
                onClick={() => { setShowCelebration(false); loadLesson(0); }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><RotateCcw size={18} /> Review Course</div>
              </button>
            </div>
          </div>
        </div>
      )}

      {showCertModal && (
        <CertificateModal
          courseName={course.title}
          studentName={user?.full_name}
          onClose={() => setShowCertModal(false)}
        />
      )}
    </div>
  );
};

export default DBWorkspace;
