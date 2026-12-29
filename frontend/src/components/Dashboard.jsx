import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../AuthContext';
import { useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useCurriculum } from '../hooks/useCurriculum';
import { projectsManifest } from '../data/projects';
import CertificateModal from './CertificateModal';
import NotificationCenter from './NotificationCenter';
import DownloadManager from './DownloadManager';
import DataSaverToggle from './DataSaverToggle';
import { useOfflineSync } from '../hooks/useOfflineSync';
import { hasAccess } from '../utils/access';
import CourseCard from './dashboard/CourseCard';
import { GraduationCap, Sun, Moon, Trophy, Flame, Users, User, Target, Scroll, Rocket, Brain, Wrench, Hammer, BookOpen, Terminal, Crown, ArrowRight, Star, Zap, Globe, Menu, X, Search, Play, Calendar, MessageSquare, Code2, Download, CloudOff, RefreshCw, Lock } from 'lucide-react';

const Dashboard = () => {
  const { user, token, logout, subscription } = useAuth();
  const navigate = useNavigate();
  const { data: curriculumData, isLoading: curriculumLoading } = useCurriculum();
  const curriculum = curriculumData?.curriculum || {};
  const courseManifest = curriculumData?.courseManifest || {};
  const [activeTab, setActiveTab] = useState(() => {
    const saved = localStorage.getItem('de_preferred_level');
    return ['Beginner', 'Intermediate', 'Advanced'].includes(saved) ? saved : 'Beginner';
  });
  const [overviewCourse, setOverviewCourse] = useState(null);
  const [certCourse, setCertCourse] = useState(null);
  const [theme, setTheme] = useState(() => {
    if (!localStorage.getItem('de_theme_v2')) {
      localStorage.setItem('de_theme_v2', '1');
      localStorage.setItem('theme', 'light');
      return 'light';
    }
    return localStorage.getItem('theme') || 'light';
  });
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [dailyChallenge, setDailyChallenge] = useState(null);
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [notifications, setNotifications] = useState([]);
  const [learningGoal, setLearningGoal] = useState(null);
  const [showDownloadManager, setShowDownloadManager] = useState(false);
  const { t, i18n } = useTranslation();
  const { pendingCount: offlinePendingCount, isSyncing: isOfflineSyncing } = useOfflineSync(token);

  const tokenEmail = (() => {
    try {
      if (!token) return null;
      const parts = token.split('.');
      if (parts.length >= 2) return JSON.parse(atob(parts[1])).sub;
    } catch (e) { return null; }
    return null;
  })();

  const currentEmail = (user?.email || tokenEmail || localStorage.getItem('user_email') || '').trim().toLowerCase();

  const isAdmin = Boolean(
    (user && (
      (user.role || '').trim().toLowerCase() === 'admin' ||
      (user.role || '').trim().toLowerCase() === 'teacher'
    )) ||
    currentEmail === 'nasaadanna@gmail.com'
  );

  const fetchNotifications = async () => {
    try {
      const res = await fetch('/notifications', { headers: { Authorization: `Bearer ${token}` }});
      if (res.ok) setNotifications(await res.json());
    } catch (e) {
      console.error(e);
    }
  };

  const markNotificationsRead = () => { setUnreadNotifs(0); };
  const clearAllNotifications = () => { setNotifications([]); setUnreadNotifs(0); };

  useEffect(() => {
    if (token) fetchNotifications();
  }, [token]);

  const changeLanguage = (lng) => {
    i18n.changeLanguage(lng);
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  // Find user's track based on goal, default to "Python Core"
  const getTrack = () => {
    if (!user) return "Python Core";
    const g = user.goal?.toLowerCase() || '';
    if (g.includes('frontend') || g.includes('ui')) return "Frontend";
    if (g.includes('backend') || g.includes('api')) return "Backend";
    if (g.includes('data') || g.includes('ml')) return "Data Science";
    if (g.includes('ai')) return "AI Engineering";
    if (g.includes('job') || g.includes('freelance')) return "Python Core";
    return "Python Core";
  };

  const [currentTrack, setCurrentTrack] = useState(() => {
    // Restore from localStorage first, fallback to goal-based track
    return localStorage.getItem('de_selected_track') || getTrack();
  });

  const handleTrackChange = (trackName) => {
    setCurrentTrack(trackName);
    localStorage.setItem('de_selected_track', trackName);
  };

  const handleLogout = () => {
    logout();
    navigate('/onboarding');
  };

  const getCourseProgress = (courseName) => {
    // Determine progress from user.progress object or similar
    if (!user || !user.progress || !user.progress[courseName]) return 0;
    return user.progress[courseName].completed_lessons || 0;
  };

  const openOverview = (courseName) => {
    setOverviewCourse(courseName);
  };

  const startCourse = (courseName) => {
    navigate(`/workspace/${encodeURIComponent(courseName)}`);
  };

  const getResumeCourseInfo = () => {
    let courseName = user?.last_active_course;
    if (!courseName || !courseManifest[courseName]) {
      // Check user.progress keys
      const progressKeys = user?.progress && typeof user.progress === 'object' ? Object.keys(user.progress) : [];
      const inProgress = progressKeys.find(k => courseManifest[k] && (user.progress[k]?.completed_lessons || 0) > 0);
      if (inProgress) {
        courseName = inProgress;
      } else {
        // Fallback to first Beginner course in currentTrack
        const trackCourses = curriculum?.[currentTrack]?.Beginner || Object.keys(courseManifest);
        courseName = trackCourses?.[0] || null;
      }
    }
    if (!courseName || !courseManifest[courseName]) return null;

    const totalLessons = courseManifest[courseName]?.lessons?.length || 1;
    const completed = getCourseProgress(courseName);
    const localSaved = localStorage.getItem(`de_last_lesson_${courseName}`);
    const localIdx = localSaved !== null ? parseInt(localSaved, 10) : null;
    const serverIdx = user?.last_active_course === courseName && typeof user?.last_active_lesson_idx === 'number'
      ? user.last_active_lesson_idx
      : completed;
    const rawIdx = localIdx !== null && !Number.isNaN(localIdx) ? Math.max(localIdx, serverIdx) : serverIdx;
    const lessonIdx = Math.min(Math.max(0, rawIdx), totalLessons - 1);

    return {
      courseName,
      lessonIdx,
      totalLessons,
      completed,
      isNewStart: completed === 0 && lessonIdx === 0 && !user?.last_active_course,
    };
  };

  const resumeInfo = getResumeCourseInfo();

  const [dbCourses, setDbCourses] = useState([]);
  const [dbCoursesLoading, setDbCoursesLoading] = useState(true);
  const [dbCoursesError, setDbCoursesError] = useState(null);

  useEffect(() => {
    fetchDBCourses();
    if (token) {
      fetchEngagementData();
    }
  }, [token]);

  const fetchEngagementData = async () => {
    try {
      // Fetch Daily Challenge
      const dcRes = await fetch('/daily-challenge/', { headers: { Authorization: `Bearer ${token}` }});
      if (dcRes.ok) setDailyChallenge(await dcRes.json());
      
      // Fetch Unread Notifications Count
      const notifRes = await fetch('/notifications/unread-count', { headers: { Authorization: `Bearer ${token}` }});
      if (notifRes.ok) {
        const data = await notifRes.json();
        setUnreadNotifs(data.count);
      }
      
      // Fetch Learning Goal
      const goalRes = await fetch('/users/me/goals/current', { headers: { Authorization: `Bearer ${token}` }});
      if (goalRes.ok) setLearningGoal(await goalRes.json());
    } catch (e) {
      console.error('Failed to fetch engagement data:', e);
    }
  };

  const handleSearch = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/catalog?search=${encodeURIComponent(searchQuery)}`);
    }
  };

  const fetchDBCourses = async () => {
    setDbCoursesLoading(true);
    setDbCoursesError(null);
    try {
      const res = await fetch('/courses/');
      if (res.ok) {
        const data = await res.json();
        setDbCourses(data);
      } else {
        setDbCoursesError('Failed to load courses. Please try again.');
      }
    } catch (e) {
      console.error(e);
      setDbCoursesError('Could not connect to the server.');
    } finally {
      setDbCoursesLoading(false);
    }
  };

  const startDBCourse = (courseId) => {
    navigate(`/db-workspace/${courseId}`);
  };

  const getDBCourseProgress = (courseName) => {
    if (!user || !user.progress || !user.progress[courseName]) return 0;
    return user.progress[courseName].completed_lesson_ids?.length || 0;
  };

    const completedCourses = [];
    Object.keys(curriculum).forEach(track => {
      Object.keys(curriculum[track]).forEach(level => {
        curriculum[track][level].forEach(courseName => {
          const manifest = courseManifest[courseName];
          if (manifest) {
            const totalLessons = manifest.lessons.length;
            const completed = getCourseProgress(courseName);
            if (totalLessons > 0 && completed >= totalLessons) {
              completedCourses.push(courseName);
            }
          }
        });
      });
    });

    // Also include any course explicitly marked completed in user progress
    if (user?.progress && typeof user.progress === 'object') {
      Object.keys(user.progress).forEach(cName => {
        if (user.progress[cName]?.is_completed) {
          completedCourses.push(cName);
        }
      });
    }

    // Include completed database courses
    if (Array.isArray(dbCourses)) {
      dbCourses.forEach(c => {
        const total = c.lesson_count || c.lessons?.length || 0;
        const done = getDBCourseProgress(c.title);
        if (total > 0 && done >= total) {
          completedCourses.push(c.title);
        }
      });
    }

    const uniqueCompletedCourses = [...new Set(completedCourses)];

  return (
    <div id="dashboard" className="screen active">
      <Helmet>
        <title>{user?.full_name ? `${user.full_name.split(' ')[0]}'s Dashboard | Digital Era` : 'Dashboard | Digital Era Academy'}</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <nav className="dash-nav">
          <div 
            className="logo-row" 
            onClick={() => navigate('/')} 
            role="button" 
            tabIndex={0} 
            onKeyDown={(e) => e.key === 'Enter' && navigate('/')}
            style={{ cursor: 'pointer' }}
            aria-label="Go to Home"
          >
            <div className="logo-icon">
              <img src="/logo-mark.png" alt="Digital Era Logo" />
            </div>
            <div className="logo-text">Digital <span>Era</span></div>
          </div>
          
          <button 
            className="mobile-menu-btn" 
            onClick={() => setIsMenuOpen(!isMenuOpen)}
            aria-label="Toggle mobile menu"
          >
            {isMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>

        <div className={`nav-right ${isMenuOpen ? 'open' : ''}`}>
          {/* Search Bar */}
          <form onSubmit={handleSearch} style={{ position: 'relative', display: 'flex', alignItems: 'center', marginRight: '4px' }}>
            <Search size={15} color="var(--text-dim)" style={{ position: 'absolute', left: '10px' }} />
            <input 
              type="text" 
              placeholder={t('dashboard.search') || "Search..."} 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                padding: '6px 10px 6px 30px',
                background: 'var(--surface)',
                color: 'var(--text)',
                border: '1px solid var(--border)',
                borderRadius: '20px',
                fontSize: '12px',
                outline: 'none',
                width: '140px'
              }}
            />
          </form>

          {/* Language Switcher */}
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Globe size={16} color="var(--text2)" style={{ position: 'absolute', left: '10px', pointerEvents: 'none' }} />
            <select
              value={i18n.language}
              onChange={(e) => changeLanguage(e.target.value)}
              style={{
                padding: '8px 12px 8px 30px',
                background: 'var(--surface)',
                color: 'var(--text)',
                border: '1px solid var(--border)',
                borderRadius: '20px',
                cursor: 'pointer',
                fontSize: '13px',
                fontWeight: 600,
                fontFamily: 'inherit',
                outline: 'none',
                appearance: 'none',
                WebkitAppearance: 'none',
                MozAppearance: 'none',
                paddingRight: '24px',
                backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%239ca3af' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")`,
                backgroundRepeat: 'no-repeat',
                backgroundPosition: 'right 8px center'
              }}
              aria-label="Select language"
            >
              <option value="en">EN</option>
              <option value="pcm">Pidgin</option>
              <option value="es">ES</option>
              <option value="fr">FR</option>
              <option value="ig">IG</option>
              <option value="yo">YO</option>
              <option value="ha">HA</option>
              <option value="sw">SW</option>
              <option value="ar">AR</option>
            </select>
          </div>
          <button 
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            style={{ padding: '8px 12px', background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '20px', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            title="Toggle Light/Dark Mode"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          
          <DataSaverToggle compact />
          
          {isAdmin && (
            <button 
              onClick={() => navigate('/teacher')}
              style={{ padding: '8px 16px', background: 'linear-gradient(135deg, #00e5a0, #00bcd4)', color: '#0d0f14', border: 'none', borderRadius: '20px', cursor: 'pointer', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px', boxShadow: '0 2px 10px rgba(0,229,160,0.3)', whiteSpace: 'nowrap' }}
              title="Open Admin Portal"
            >
              <Crown size={16} /> Admin Portal
            </button>
          )}
          <button 
            onClick={() => navigate('/community')}
            style={{ padding: '8px 16px', background: 'var(--surface2)', color: '#3b82f6', border: '1px solid var(--border)', borderRadius: '20px', cursor: 'pointer', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <MessageSquare size={16} /> Forum
          </button>
          
          <button 
            onClick={() => navigate('/sandbox')}
            style={{ padding: '8px 16px', background: 'var(--surface2)', color: 'var(--accent)', border: '1px solid var(--border)', borderRadius: '20px', cursor: 'pointer', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Code2 size={16} /> Sandbox
          </button>

          <button 
            onClick={() => setShowDownloadManager(true)}
            style={{ padding: '8px 16px', background: 'var(--surface2)', color: '#f59e0b', border: '1px solid var(--border)', borderRadius: '20px', cursor: 'pointer', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px', position: 'relative' }}
            title="Download courses for offline learning"
          >
            <Download size={16} /> Offline
            {offlinePendingCount > 0 && (
              <span style={{
                position: 'absolute', top: '-4px', right: '-4px',
                background: isOfflineSyncing ? '#3b82f6' : '#f59e0b',
                color: 'white', fontSize: '0.65rem', fontWeight: 700,
                minWidth: '18px', height: '18px', borderRadius: '100px',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                padding: '0 4px',
              }}>
                {isOfflineSyncing ? <RefreshCw size={10} style={{ animation: 'spin 1s linear infinite' }} /> : offlinePendingCount}
              </span>
            )}
          </button>

          <button 
            onClick={() => navigate('/leaderboard')}
            style={{ padding: '8px 16px', background: 'var(--surface2)', color: 'var(--accent3)', border: '1px solid var(--border)', borderRadius: '20px', cursor: 'pointer', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Trophy size={16} /> {t('dashboard.leaderboard') || 'Leaderboard'}
          </button>
          <div className="streak-badge">
            <Flame 
              size={16} 
              color="var(--accent3)" 
              style={{ animation: user?.streak > 0 ? 'pulse 2s infinite' : 'none' }} 
            /> 
            <span>{user?.streak || 0}</span> day streak
          </div>
          
          <NotificationCenter 
            notifications={notifications} 
            markAsRead={markNotificationsRead} 
            clearAll={clearAllNotifications} 
          />
          <button 
            onClick={() => navigate('/profile')}
            style={{ padding: '8px 16px', background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '20px', cursor: 'pointer', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <User size={16} /> Profile
          </button>
          <button 
            onClick={handleLogout}
            style={{ padding: '8px 16px', background: 'transparent', color: 'var(--text-dim)', border: '1px solid var(--border)', borderRadius: '20px', cursor: 'pointer', fontWeight: 'bold' }}
          >
            {t('dashboard.logout') || 'Logout'}
          </button>
        </div>
      </nav>

      <div className="dash-body">
        {curriculumLoading ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', padding: '24px' }}>
            <div style={{ height: '200px', background: 'var(--surface)', borderRadius: '16px', animation: 'pulse 1.5s infinite' }}></div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '24px' }}>
              {Array(3).fill(0).map((_, i) => <div key={i} style={{ height: '180px', background: 'var(--surface)', borderRadius: '16px', animation: 'pulse 1.5s infinite' }}></div>)}
            </div>
          </div>
        ) : (
          <>
            {/* Primary Action: Continue Learning First */}
            {resumeInfo && (
              <div
                onClick={() => startCourse(resumeInfo.courseName)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && startCourse(resumeInfo.courseName)}
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--accent)',
                  borderRadius: '14px',
                  padding: '20px 24px',
                  marginBottom: '24px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '20px',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                  <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.8px', color: 'var(--accent)', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Play size={14} fill="var(--accent)" />
                    {resumeInfo.isNewStart ? 'Recommended Starting Course' : 'Continue Learning'}
                  </div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: 'var(--text)', marginBottom: '4px' }}>
                    {resumeInfo.courseName}
                  </div>
                  <div style={{ fontSize: '13px', color: 'var(--text2)', marginBottom: '12px' }}>
                    Lesson {resumeInfo.lessonIdx + 1} of {resumeInfo.totalLessons} • {resumeInfo.completed} completed
                  </div>
                  <div className="bar-bg" style={{ maxWidth: '360px' }}>
                    <div
                      className="bar-fill"
                      style={{ width: `${Math.round((resumeInfo.completed / resumeInfo.totalLessons) * 100)}%` }}
                    ></div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); startCourse(resumeInfo.courseName); }}
                  style={{
                    minHeight: '44px',
                    padding: '10px 20px',
                    background: 'var(--accent)',
                    color: 'var(--accent-fg)',
                    border: 'none',
                    borderRadius: '8px',
                    fontWeight: 700,
                    fontSize: '14px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Play size={16} fill="#0d0f14" />
                  {resumeInfo.isNewStart ? 'Start Lesson 1' : `Resume Lesson ${resumeInfo.lessonIdx + 1}`}
                </button>
              </div>
            )}

            <div className="dash-hero">
              <div className="hero-left" style={{ position: 'relative', zIndex: 1 }}>
                <h2>{t('dashboard.welcome')}, <span>{user?.full_name?.split(' ')?.[0] || currentEmail?.split('@')?.[0] || 'Student'}</span>!</h2>
                <div className="hero-track-row" style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', color: 'var(--text-dim)', flexWrap: 'wrap' }}>
                  <span style={{ whiteSpace: 'nowrap' }}>Track:</span>
                  <select 
                    value={currentTrack} 
                    onChange={(e) => handleTrackChange(e.target.value)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '8px',
                      background: 'var(--surface2)',
                      color: 'var(--accent)',
                      border: '1px solid var(--border)',
                      outline: 'none',
                      fontFamily: 'inherit',
                      fontSize: '15px',
                      fontWeight: '600',
                      cursor: 'pointer',
                      minHeight: '44px',
                      touchAction: 'manipulation',
                      WebkitTapHighlightColor: 'transparent',
                      maxWidth: '220px',
                      flex: '1 1 auto'
                    }}
                    aria-label="Select your learning track"
                  >
                    {Object.keys(curriculum).map(trackName => (
                      <option key={trackName} value={trackName}>{trackName}</option>
                    ))}
                  </select>
                  <button 
                    onClick={() => navigate(`/assessment/${encodeURIComponent(currentTrack)}`)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '8px',
                      background: 'var(--surface2)',
                      color: 'var(--text)',
                      border: '1px solid var(--border)',
                      outline: 'none',
                      fontFamily: 'inherit',
                      fontSize: '13px',
                      fontWeight: '600',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      minHeight: '44px',
                      whiteSpace: 'nowrap',
                      touchAction: 'manipulation'
                    }}
                  >
                    <Target size={14} color="var(--accent3)" /> Skill Check
                  </button>
                </div>
                <div className="hero-stats">
                  <div className="stat-item">
                    <div className="stat-num" style={{ display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center' }}>
                      <Zap size={22} color="var(--accent)" /> {user?.xp || 0}
                    </div>
                    <div className="stat-label">Total XP</div>
                  </div>
                  <div className="stat-item">
                    <div className="stat-num">{user?.level || 'Beginner'}</div>
                    <div className="stat-label">Current Level</div>
                  </div>
                </div>

                {/* Badges Section */}
                {(user?.streak >= 7 || user?.level === 'Master' || user?.xp >= 100) && (
                  <div style={{ display: 'flex', gap: '10px', marginTop: '16px', flexWrap: 'wrap' }}>
                    {user?.streak >= 7 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.2)', borderRadius: '20px', color: 'var(--accent3)', fontSize: '12px', fontWeight: 'bold' }}>
                        <Flame size={14} /> 7-Day Streak
                      </div>
                    )}
                    {user?.level === 'Master' && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', background: 'rgba(234,179,8,0.1)', border: '1px solid rgba(234,179,8,0.2)', borderRadius: '20px', color: '#eab308', fontSize: '12px', fontWeight: 'bold' }}>
                        <Star size={14} /> Python Master
                      </div>
                    )}
                    {user?.xp >= 100 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 12px', background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.2)', borderRadius: '20px', color: 'var(--accent2)', fontSize: '12px', fontWeight: 'bold' }}>
                        <Trophy size={14} /> Century Club (100+ XP)
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

        {/* Engagement Row: Daily Challenge & Weekly Goal */}
        {(dailyChallenge || learningGoal) && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px', marginBottom: '32px' }}>

          {/* Daily Challenge */}
          {dailyChallenge && (
            <div className="track-card" onClick={() => navigate('/daily-challenge')} style={{ background: 'linear-gradient(145deg, var(--surface), rgba(59, 130, 246, 0.1))', border: '1px solid var(--accent2)', cursor: 'pointer' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Calendar size={20} color="var(--accent2)" />
                  <h3 style={{ margin: 0, fontSize: '16px' }}>Daily Practice</h3>
                </div>
                {dailyChallenge.already_completed ? (
                  <span style={{ fontSize: '12px', background: 'rgba(0,229,160,0.2)', color: 'var(--accent)', padding: '4px 8px', borderRadius: '12px', fontWeight: 'bold' }}>Completed</span>
                ) : (
                  <span style={{ fontSize: '12px', background: 'rgba(245,158,11,0.2)', color: '#f59e0b', padding: '4px 8px', borderRadius: '12px', fontWeight: 'bold' }}>Pending</span>
                )}
              </div>
              <div style={{ fontWeight: 'bold', fontSize: '16px', marginBottom: '8px' }}>{dailyChallenge.title}</div>
              <div style={{ color: 'var(--text-dim)', fontSize: '14px', marginBottom: '16px' }}>
                Earn +{dailyChallenge.xp_reward} XP and extend your streak!
              </div>
              <button style={{ width: '100%', padding: '8px', background: dailyChallenge.already_completed ? 'var(--surface2)' : 'var(--accent2)', color: dailyChallenge.already_completed ? 'var(--text-dim)' : '#fff', border: 'none', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}>
                {dailyChallenge.already_completed ? 'Review Solution' : 'Solve Challenge'}
              </button>
            </div>
          )}

          {/* Weekly Goal */}
          {learningGoal && (
            <div className="track-card" onClick={() => navigate('/profile')} style={{ background: 'linear-gradient(145deg, var(--surface), rgba(245, 158, 11, 0.1))', border: '1px solid var(--accent3)', cursor: 'pointer' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                <Target size={20} color="var(--accent3)" />
                <h3 style={{ margin: 0, fontSize: '16px' }}>Weekly Goal</h3>
              </div>
              <div style={{ fontWeight: 'bold', fontSize: '18px', marginBottom: '8px' }}>
                {learningGoal.actual_days} / {learningGoal.target_days} Days
              </div>
              <div style={{ color: 'var(--text-dim)', fontSize: '14px', marginBottom: '16px' }}>
                You're on track! Keep learning to hit your goal.
              </div>
              <div className="track-progress-bar">
                <div className="bar-bg">
                  <div className="bar-fill" style={{ background: 'var(--accent3)', width: `${Math.min(100, (learningGoal.actual_days / learningGoal.target_days) * 100)}%` }}></div>
                </div>
              </div>
            </div>
          )}
        </div>
        )}

        {/* Upgrade Banner for Free Users */}
        {subscription && !subscription.is_pro && (
          <div 
            onClick={() => navigate('/pricing')}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === 'Enter' && navigate('/pricing')}
            style={{
              background: 'linear-gradient(135deg, rgba(0,229,160,0.08), rgba(59,130,246,0.08))',
              border: '1px solid var(--accent)',
              borderRadius: '16px',
              padding: '20px 28px',
              marginBottom: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              cursor: 'pointer',
              transition: 'transform 0.2s, box-shadow 0.2s',
              flexWrap: 'wrap',
              gap: '16px'
            }}
            onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 8px 30px rgba(0,229,160,0.15)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = 'none'; }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <div style={{
                width: '44px', height: '44px', borderRadius: '12px',
                background: 'rgba(0,229,160,0.15)',
                display: 'flex', alignItems: 'center', justifyContent: 'center'
              }}>
                <Crown size={22} color="var(--accent)" />
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: '15px', marginBottom: '4px' }}>Upgrade to Pro</div>
                <div style={{ color: 'var(--text2)', fontSize: '13px' }}>Unlock all courses, unlimited AI tutor, certificates & more</div>
              </div>
            </div>
            <div style={{
              display: 'flex', alignItems: 'center', gap: '8px',
              background: 'var(--accent)', color: '#0d0f14',
              padding: '10px 20px', borderRadius: '100px',
              fontWeight: 700, fontSize: '13px', whiteSpace: 'nowrap'
            }}>
              See Plans <ArrowRight size={14} />
            </div>
          </div>
        )}

        {/* Pro Badge */}
        {subscription?.is_pro && (
          <div style={{
            background: 'rgba(0,229,160,0.08)',
            border: '1px solid rgba(0,229,160,0.2)',
            borderRadius: '12px',
            padding: '12px 20px',
            marginBottom: '24px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '13px',
            color: 'var(--accent)'
          }}>
            <Crown size={16} /> <strong>Pro Member</strong> — You have full access to all features
          </div>
        )}

        {uniqueCompletedCourses.length > 0 && (
          <>
            <div className="section-title">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><Trophy size={20} color="var(--accent3)" /> Your Certificates <span>({uniqueCompletedCourses.length})</span></div>
            </div>
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '40px' }}>
              {uniqueCompletedCourses.map(c => (
                <div 
                  key={c}
                  onClick={() => setCertCourse(c)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && setCertCourse(c)}
                  aria-label={`View Certificate for ${c}`}
                  style={{
                    padding: '12px 20px', background: 'rgba(0, 229, 160, 0.08)',
                    border: '1px solid var(--accent)', borderRadius: '12px',
                    color: 'white', cursor: 'pointer', display: 'flex',
                    alignItems: 'center', gap: '8px', fontWeight: 'bold'
                  }}
                >
                  <Scroll size={16} /> {c}
                </div>
              ))}
            </div>
          </>
        )}


        <div className="section-title">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><Wrench size={20} color="var(--accent)" /> Guided Projects</div> <span>Build real-world applications</span>
        </div>
        <div className="track-grid" style={{ marginBottom: '40px' }}>
          {Object.values(projectsManifest).map(project => (
            <div 
              key={project.id} 
              className="track-card" 
              onClick={() => navigate(`/project/${project.id}`)} 
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && navigate(`/project/${project.id}`)}
              aria-label={`Project: ${project.title}`}
              style={{ border: '1px solid var(--accent3)' }}
            >
              <div className="track-card-icon"><Hammer size={32} strokeWidth={1.5} /></div>
              <div className="track-card-name">{project.title}</div>
              <div className="track-card-desc">{project.description}</div>
              <div className="track-card-meta">
                <span className={`track-tag tag-intermediate`}>{project.difficulty}</span>
                <span className="track-tag tag-beginner" style={{ marginLeft: '10px' }}>+{project.xp} XP</span>
              </div>
            </div>
          ))}
        </div>

        <div className="section-title">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}><BookOpen size={20} color="var(--accent)" /> Learning Path</div> <span>Select your difficulty level</span>
        </div>

        <div className="level-tabs-row">
          {['Beginner', 'Intermediate', 'Advanced'].map(lvl => (
            <button 
              key={lvl}
              onClick={() => setActiveTab(lvl)}
              aria-pressed={activeTab === lvl}
              style={{
                padding: '8px 20px',
                background: activeTab === lvl ? 'var(--accent)' : 'var(--surface)',
                color: activeTab === lvl ? '#0d0f14' : 'var(--text)',
                border: activeTab === lvl ? '1px solid var(--accent)' : '1px solid var(--border)',
                borderRadius: '20px',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '13px',
                transition: 'all 0.2s',
                minHeight: '44px'
              }}
            >
              {lvl}
            </button>
          ))}
        </div>

        <div className="course-list">
          {curriculum[currentTrack] && curriculum[currentTrack][activeTab]?.length > 0 ? (
            curriculum[currentTrack][activeTab].map((courseName, i) => {
              const manifest = courseManifest[courseName];
              const totalLessons = manifest ? manifest.lessons.length : 0;
              const completed = getCourseProgress(courseName);
              const progressPct = totalLessons > 0 ? (completed / totalLessons) * 100 : 0;
              const delayClass = `card-enter card-enter-${Math.min(i + 1, 6)}`;
              const isLocked = !hasAccess(activeTab, currentTrack, courseName, subscription);

              return (
                <CourseCard 
                  key={courseName}
                  courseName={courseName}
                  activeTab={activeTab}
                  currentTrack={currentTrack}
                  subscription={subscription}
                  openOverview={openOverview}
                  delayClass={delayClass}
                  totalLessons={totalLessons}
                  completed={completed}
                />
              );
            })
          ) : (
            /* Empty state when no courses exist for this track+level */
            <div style={{
              gridColumn: '1 / -1',
              textAlign: 'center',
              padding: '60px 24px',
              background: 'var(--surface)',
              borderRadius: '16px',
              border: '1px solid var(--border)'
            }}>
              <div style={{ fontSize: '48px', marginBottom: '16px' }}>📚</div>
              <h3 style={{ fontFamily: 'var(--font-display)', fontSize: '18px', fontWeight: 700, marginBottom: '8px', color: 'var(--text)' }}>
                No {activeTab} courses in {currentTrack}
              </h3>
              <p style={{ color: 'var(--text2)', fontSize: '14px', marginBottom: '20px' }}>
                Try a different level or switch your learning track above.
              </p>
              <div style={{ display: 'flex', gap: '10px', justifyContent: 'center', flexWrap: 'wrap' }}>
                {['Beginner', 'Intermediate', 'Advanced']
                  .filter(l => l !== activeTab && curriculum[currentTrack]?.[l]?.length > 0)
                  .map(l => (
                    <button
                      key={l}
                      onClick={() => setActiveTab(l)}
                      style={{
                        padding: '8px 20px', borderRadius: '20px', cursor: 'pointer',
                        background: 'var(--accent)', color: '#000',
                        border: 'none', fontWeight: 'bold', fontSize: '13px'
                      }}
                    >
                      View {l} courses
                    </button>
                  ))
                }
              </div>
            </div>
          )}
        </div>
          </>
        )}
      </div>

      {overviewCourse && (
        <div 
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, 
            backgroundColor: 'rgba(0,0,0,0.8)', display: 'flex', 
            justifyContent: 'center', alignItems: 'center', zIndex: 1000
          }}
          role="dialog"
          aria-modal="true"
          aria-label="Course Overview"
        >
          <div style={{
            background: 'var(--surface)', padding: '30px', borderRadius: '16px',
            width: '100%', maxWidth: '500px', border: '1px solid var(--border)'
          }}>
            <h2 style={{ marginTop: 0, color: 'var(--text)' }}>{overviewCourse}</h2>
            <p style={{ color: 'var(--text-dim)', marginBottom: '20px' }}>What you will learn in this course:</p>
            <ul style={{ color: 'var(--text)', paddingLeft: '20px', marginBottom: '30px', lineHeight: '1.8' }}>
              {courseManifest[overviewCourse]?.lessons.map((lesson, idx) => {
                const isLessonFree = activeTab === 'Beginner' && idx < 3;
                return (
                  <li key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingRight: '8px', marginBottom: '4px' }}>
                    <span><strong>{idx + 1}.</strong> {lesson.title}</span>
                    {!subscription?.is_pro && activeTab === 'Beginner' && (
                      <span style={{ 
                        fontSize: '10px', 
                        fontWeight: 'bold',
                        padding: '2px 8px', 
                        borderRadius: '10px',
                        background: isLessonFree ? 'rgba(0, 229, 160, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                        color: isLessonFree ? 'var(--accent)' : '#ef4444',
                        border: `1px solid ${isLessonFree ? 'rgba(0, 229, 160, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`
                      }}>
                        {isLessonFree ? 'FREE' : 'PRO'}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
              <button 
                onClick={() => setOverviewCourse(null)}
                style={{ padding: '10px 20px', background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}
              >
                Cancel
              </button>
              <button 
                onClick={() => startCourse(overviewCourse)}
                style={{ padding: '10px 20px', background: 'var(--accent)', color: '#000', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}
              >
                Start Course
              </button>
            </div>
          </div>
        </div>
      )}

      {certCourse && (
        <CertificateModal
          courseName={certCourse}
          studentName={user?.full_name || user?.email?.split('@')?.[0] || 'Student'}
          onClose={() => setCertCourse(null)}
        />
      )}

      <DownloadManager
        isOpen={showDownloadManager}
        onClose={() => setShowDownloadManager(false)}
        curriculum={curriculum}
        courseManifest={courseManifest}
      />
    </div>
  );
};

export default Dashboard;
