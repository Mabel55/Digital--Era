import React, { memo } from 'react';
import { Terminal, Lock, ChevronRight } from 'lucide-react';
import { hasAccess } from '../../utils/access';
import { useNavigate } from 'react-router-dom';

const CourseCard = ({
  courseName,
  activeTab,
  currentTrack,
  subscription,
  openOverview,
  totalLessons,
  completed,
}) => {
  const navigate = useNavigate();
  const progressPct = totalLessons > 0 ? Math.min(100, Math.round((completed / totalLessons) * 100)) : 0;
  const isLocked = !hasAccess(activeTab, currentTrack, courseName, subscription);

  return (
    <div
      className={`course-row ${isLocked ? 'locked' : ''}`}
      onClick={() => isLocked ? navigate('/pricing') : openOverview(courseName)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && (isLocked ? navigate('/pricing') : openOverview(courseName))}
      aria-label={`Course: ${courseName}`}
    >
      <div className="course-row-icon">
        {isLocked ? <Lock size={18} color="#ef4444" /> : <Terminal size={18} color="var(--accent)" />}
      </div>

      <div className="course-row-main">
        <div className="course-row-title">{courseName}</div>
        <div className="course-row-meta">
          <span>{totalLessons} lessons</span>
          <span>•</span>
          <span>{isLocked ? 'Pro' : `${completed}/${totalLessons} done`}</span>
        </div>
      </div>

      <div className="course-row-progress">
        <div className="course-row-bar">
          <div className="course-row-bar-fill" style={{ width: `${progressPct}%` }}></div>
        </div>
        <span className="course-row-pct">{progressPct}%</span>
        <ChevronRight size={16} color="var(--text3)" />
      </div>
    </div>
  );
};

export default memo(CourseCard);
