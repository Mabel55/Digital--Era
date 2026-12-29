import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../AuthContext';
import { Users, BookOpen, Flame, CheckCircle2, XCircle, DollarSign, Bot, Crown, Activity, Search, PlusCircle, Check, Sparkles, Download } from 'lucide-react';

const TeacherDashboard = () => {
  const { token, user } = useAuth();
  const navigate = useNavigate();
  const [students, setStudents] = useState([]);
  const [loadingStudents, setLoadingStudents] = useState(true);
  const [studentsError, setStudentsError] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadStatus, setUploadStatus] = useState('');
  const [courseTitle, setCourseTitle] = useState('');
  const [courseLevel, setCourseLevel] = useState('Beginner');
  const [courseTrack, setCourseTrack] = useState('General');
  const [isUploading, setIsUploading] = useState(false);

  const [studentSearch, setStudentSearch] = useState('');
  const [grantNotification, setGrantNotification] = useState('');

  const [grantModalOpen, setGrantModalOpen] = useState(false);
  const [grantTargetUser, setGrantTargetUser] = useState(null);
  const [grantAccessType, setGrantAccessType] = useState('full_pro');
  const [grantTargetName, setGrantTargetName] = useState('');
  const [grantDurationMonths, setGrantDurationMonths] = useState('');

  const [emailGrantModalOpen, setEmailGrantModalOpen] = useState(false);
  const [grantEmail, setGrantEmail] = useState('');

  const tokenEmail = (() => {
    try {
      if (!token) return null;
      const parts = token.split('.');
      if (parts.length >= 2) return JSON.parse(atob(parts[1])).sub;
    } catch (e) { return null; }
    return null;
  })();

  const currentEmail = (user?.email || tokenEmail || localStorage.getItem('user_email') || '').trim().toLowerCase();

  useEffect(() => {
    if (user && (user.role || '').toLowerCase() !== 'admin' && (user.role || '').toLowerCase() !== 'teacher' && currentEmail !== 'nasaadanna@gmail.com') {
      navigate('/');
    }
  }, [user, currentEmail, navigate]);

  useEffect(() => {
    fetchStudents();
    fetchMetrics();
  }, [token]);

  const fetchMetrics = async () => {
    const activeToken = token || localStorage.getItem('token');
    if (!activeToken) return;
    try {
      const res = await fetch('/users/admin/analytics', {
        headers: { 'Authorization': `Bearer ${activeToken}` }
      });
      if (res.ok) {
        const data = await res.json();
        setMetrics(data);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchStudents = async () => {
    const activeToken = token || localStorage.getItem('token');
    if (!activeToken) return;
    setLoadingStudents(true);
    setStudentsError(null);
    try {
      let res = await fetch('/users/admin/all-students', {
        headers: { 'Authorization': `Bearer ${activeToken}` }
      });
      if (!res.ok) {
        res = await fetch('/users/', {
          headers: { 'Authorization': `Bearer ${activeToken}` }
        });
      }
      if (res.ok) {
        const data = await res.json();
        setStudents(Array.isArray(data) ? data : []);
      } else {
        const err = await res.json().catch(() => ({}));
        setStudentsError(err.detail || `Server returned error (${res.status})`);
      }
    } catch (e) {
      console.error(e);
      setStudentsError(e.message || 'Failed to connect to server');
    } finally {
      setLoadingStudents(false);
    }
  };

  const openGrantModal = (user) => {
    setGrantTargetUser(user);
    setGrantAccessType('full_pro');
    setGrantTargetName('');
    setGrantDurationMonths('');
    setGrantModalOpen(true);
  };

  const openEmailGrantModal = () => {
    setGrantEmail('');
    setGrantAccessType('full_pro');
    setGrantTargetName('');
    setGrantDurationMonths('');
    setEmailGrantModalOpen(true);
  };

  const submitGrantPro = async () => {
    if (!grantTargetUser) return;
    const activeToken = token || localStorage.getItem('token');
    try {
      const payload = {
        access_type: grantAccessType,
        target_name: grantTargetName || null,
        duration_months: grantDurationMonths ? parseInt(grantDurationMonths, 10) : null
      };

      const res = await fetch(`/users/admin/users/${grantTargetUser.id}/grant-pro`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${activeToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setGrantNotification(data.message || `Access granted to ${grantTargetUser.email}!`);
        const months = grantDurationMonths ? parseInt(grantDurationMonths, 10) : null;
        const expDate = months ? new Date(Date.now() + months * 30 * 24 * 3600 * 1000).toISOString() : null;
        const isFullPro = grantAccessType === 'full_pro';
        const grantKey = isFullPro ? null : `${grantAccessType}:${grantTargetName}`;

        setStudents(prev => prev.map(s => {
          if (s.id === grantTargetUser.id) {
            const currentGrants = s.subscription?.access_grants || {};
            const updatedGrants = grantKey ? { ...currentGrants, [grantKey]: expDate } : currentGrants;
            return {
              ...s,
              subscription: {
                ...(s.subscription || {}),
                plan: isFullPro ? (months ? 'pro_monthly' : 'pro_lifetime') : (s.subscription?.plan || 'free'),
                is_pro: isFullPro ? true : Boolean(s.subscription?.is_pro),
                has_grants: true,
                access_grants: updatedGrants
              }
            };
          }
          return s;
        }));

        fetchStudents();
        fetchMetrics();
        setGrantModalOpen(false);
        setGrantTargetUser(null);
        setTimeout(() => setGrantNotification(''), 6000);
      } else {
        let errorMsg = "Failed to grant access";
        if (typeof data.detail === 'string') {
          errorMsg = data.detail;
        } else if (Array.isArray(data.detail) && data.detail.length > 0) {
          errorMsg = data.detail.map(d => d.msg || d.message || JSON.stringify(d)).join(', ');
        } else if (data.message) {
          errorMsg = data.message;
        }
        alert(errorMsg);
      }
    } catch (e) {
      console.error(e);
      alert("Network error while granting access");
    }
  };

  const submitGrantProByEmail = async () => {
    const emailList = grantEmail
      .split(/[\n,;]+/)
      .map(e => e.trim())
      .filter(Boolean);
    if (emailList.length === 0) return;

    const activeToken = token || localStorage.getItem('token');
    try {
      const isBatch = emailList.length > 1;
      const endpoint = isBatch ? '/users/admin/grant-pro-batch' : '/users/admin/grant-pro-by-email';
      const payload = isBatch
        ? {
          emails: emailList,
          access_type: grantAccessType,
          target_name: grantTargetName || null,
          duration_months: grantDurationMonths ? parseInt(grantDurationMonths, 10) : null
        }
        : {
          email: emailList[0],
          access_type: grantAccessType,
          target_name: grantTargetName || null,
          duration_months: grantDurationMonths ? parseInt(grantDurationMonths, 10) : null
        };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${activeToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setGrantNotification(data.message || `Granted access to ${emailList.length} student(s)!`);
        const emailSet = new Set(emailList.map(e => e.toLowerCase()));
        const months = grantDurationMonths ? parseInt(grantDurationMonths, 10) : null;
        const expDate = months ? new Date(Date.now() + months * 30 * 24 * 3600 * 1000).toISOString() : null;
        const isFullPro = grantAccessType === 'full_pro';
        const grantKey = isFullPro ? null : `${grantAccessType}:${grantTargetName}`;

        setStudents(prev => prev.map(s => {
          if (emailSet.has((s.email || '').toLowerCase())) {
            const currentGrants = s.subscription?.access_grants || {};
            const updatedGrants = grantKey ? { ...currentGrants, [grantKey]: expDate } : currentGrants;
            return {
              ...s,
              subscription: {
                ...(s.subscription || {}),
                plan: isFullPro ? (months ? 'pro_monthly' : 'pro_lifetime') : (s.subscription?.plan || 'free'),
                is_pro: isFullPro ? true : Boolean(s.subscription?.is_pro),
                has_grants: true,
                access_grants: updatedGrants
              }
            };
          }
          return s;
        }));

        fetchStudents();
        fetchMetrics();
        setEmailGrantModalOpen(false);
        setGrantEmail('');
        setTimeout(() => setGrantNotification(''), 6000);
      } else {
        let errorMsg = "Failed to grant access";
        if (typeof data.detail === 'string') {
          errorMsg = data.detail;
        } else if (Array.isArray(data.detail) && data.detail.length > 0) {
          errorMsg = data.detail.map(d => d.msg || d.message || JSON.stringify(d)).join(', ');
        } else if (data.message) {
          errorMsg = data.message;
        }
        alert(errorMsg);
      }
    } catch (e) {
      console.error(e);
      alert("Network error granting access");
    }
  };

  const handleRevokeAccess = async (student) => {
    if (!window.confirm(`Revoke all Pro and Track/Course grants for ${student.email}?`)) return;
    const activeToken = token || localStorage.getItem('token');
    try {
      const res = await fetch(`/users/admin/users/${student.id}/revoke-access`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${activeToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({})
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setGrantNotification(data.message || `Revoked access for ${student.email}`);
        setStudents(prev => prev.map(s => s.id === student.id ? {
          ...s,
          subscription: { ...(s.subscription || {}), plan: 'free', is_pro: false, has_grants: false, access_grants: {} }
        } : s));
        fetchStudents();
        fetchMetrics();
        setTimeout(() => setGrantNotification(''), 5000);
      } else {
        alert(data.detail || 'Failed to revoke access');
      }
    } catch (e) {
      console.error(e);
      alert('Network error revoking access');
    }
  };

  const exportRosterCSV = () => {
    const headers = ['ID', 'Full Name', 'Email', 'Role', 'Status', 'Plan', 'Access Grants', 'XP', 'Level', 'Streak'];
    const escapeCSV = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = filteredStudents.map(s => {
      const grants = s.subscription?.access_grants ? Object.keys(s.subscription.access_grants).join('; ') : '';
      return [
        s.id,
        s.full_name || '',
        s.email || '',
        s.role || 'student',
        s.is_active ? 'Active' : 'Blocked',
        s.subscription?.is_pro ? (s.subscription?.plan || 'pro') : (grants ? 'Track/Course Grant' : 'Free'),
        grants,
        s.xp || 0,
        s.level || 'Beginner',
        s.streak || 0
      ].map(escapeCSV).join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `digital_era_students_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleToggleBlock = async (userId) => {
    if (!window.confirm("Are you sure you want to toggle the block status of this user?")) return;
    const activeToken = token || localStorage.getItem('token');
    try {
      const res = await fetch(`/users/admin/users/${userId}/toggle-block`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${activeToken}` }
      });
      if (res.ok) {
        fetchStudents();
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.detail || "Failed to toggle block");
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!uploadFile || !courseTitle) {
      setUploadStatus('Please select a file and enter a course title.');
      return;
    }

    setUploadStatus('Uploading and training AI Brain... this may take a minute.');
    setIsUploading(true);

    const formData = new FormData();
    formData.append('file', uploadFile);
    formData.append('course_title', courseTitle);
    formData.append('course_level', courseLevel);
    formData.append('course_track', courseTrack);

    const activeToken = token || localStorage.getItem('token');
    try {
      const res = await fetch('/teachers/upload-pdf/', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${activeToken}` },
        body: formData
      });

      if (res.ok) {
        const data = await res.json();
        setUploadStatus(`Success: ${data.message}`);
        setUploadFile(null);
        setCourseTitle('');
      } else {
        const errorData = await res.json().catch(() => ({}));
        setUploadStatus(`Error: ${errorData.detail || 'Upload failed'}`);
      }
    } catch (e) {
      setUploadStatus(`Error: ${e.message}`);
    } finally {
      setIsUploading(false);
    }
  };

  const filteredStudents = students.filter(student => {
    if (!studentSearch.trim()) return true;
    const q = studentSearch.toLowerCase();
    const nameMatch = (student.full_name || '').toLowerCase().includes(q);
    const emailMatch = (student.email || '').toLowerCase().includes(q);
    return nameMatch || emailMatch;
  });

  const hasActiveAccess = (s) => {
    if (s.subscription?.is_pro) return true;
    if (s.subscription?.has_grants) return true;
    const grants = s.subscription?.access_grants;
    if (grants && typeof grants === 'object' && Object.keys(grants).length > 0) {
      const now = new Date();
      return Object.values(grants).some(exp => exp === null || exp === undefined || new Date(exp) > now);
    }
    return false;
  };

  const proCount = students.filter(hasActiveAccess).length;
  const freeCount = students.length - proCount;

  return (
    <div style={{ padding: '40px', maxWidth: '1200px', margin: '0 auto', color: 'var(--text-bright)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '30px', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: '12px', margin: 0 }}><Activity size={32} color="var(--accent)" /> Admin Dashboard</h1>
          <p style={{ margin: '6px 0 0 0', color: 'var(--text-dim)', fontSize: '14px' }}>
            Manage platform students, grant Pro access, upload course PDFs, and track live analytics.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '12px' }}>
          <button
            onClick={openEmailGrantModal}
            style={{ padding: '10px 18px', background: 'linear-gradient(135deg, #00e5a0, #00bcd4)', color: '#0d0f14', borderRadius: '8px', border: 'none', cursor: 'pointer', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Crown size={16} /> Grant Pro by Email
          </button>
          <button
            onClick={() => navigate('/')}
            style={{ padding: '10px 20px', background: 'var(--surface)', color: 'var(--text)', borderRadius: '8px', border: '1px solid var(--border)', cursor: 'pointer' }}
            aria-label="Back to Home"
          >
            ← Back to Dashboard
          </button>
        </div>
      </div>

      {grantNotification && (
        <div style={{ padding: '14px 20px', background: 'rgba(0, 229, 160, 0.15)', border: '1px solid var(--accent)', borderRadius: '10px', color: 'var(--accent)', fontWeight: 'bold', marginBottom: '24px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <CheckCircle2 size={18} /> {grantNotification}
        </div>
      )}

      {/* Analytics & Student Count Metrics Cards */}
      <div className="admin-metrics-grid" style={{ marginBottom: '32px' }}>
        <div className="admin-metric-card">
          <div className="admin-metric-title"><Users size={16} color="var(--accent2)" /> Total Registered Students</div>
          <div className="admin-metric-value">{students.length || metrics?.total_users || 0}</div>
        </div>
        <div className="admin-metric-card">
          <div className="admin-metric-title"><Crown size={16} color="var(--accent)" /> Active Pro Students</div>
          <div className="admin-metric-value">{proCount || metrics?.active_pro_users || 0}</div>
        </div>
        <div className="admin-metric-card">
          <div className="admin-metric-title"><Users size={16} color="var(--accent3)" /> Free Tier Students</div>
          <div className="admin-metric-value">{freeCount}</div>
        </div>
        <div className="admin-metric-card">
          <div className="admin-metric-title"><Bot size={16} color="var(--accent)" /> AI Queries Today</div>
          <div className="admin-metric-value">{metrics?.ai_messages_today ?? 0}</div>
        </div>
        <div className="admin-metric-card">
          <div className="admin-metric-title"><DollarSign size={16} color="var(--accent)" /> Paystack MRR</div>
          <div className="admin-metric-value">${metrics?.mrr ?? '0.00'}</div>
        </div>
      </div>

      <div className="admin-panels-grid">
        {/* PDF Uploader Section */}
        <div style={{ background: 'var(--surface)', padding: '30px', borderRadius: '12px', border: '1px solid var(--border)' }}>
          <h2 style={{ marginBottom: '20px', color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: '8px' }}><BookOpen size={24} /> Upload Course Material</h2>
          <p style={{ marginBottom: '20px', color: 'var(--text-dim)' }}>Upload a PDF textbook or syllabus. The AI Brain will automatically ingest this document to provide highly context-aware tutoring to your students.</p>

          <form onSubmit={handleUpload} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>Course Title:</label>
              <input
                type="text"
                value={courseTitle}
                onChange={(e) => setCourseTitle(e.target.value)}
                placeholder="e.g. Intro to Data Science"
                style={{ width: '100%', padding: '12px', borderRadius: '8px', background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)' }}
              />
            </div>

            <div style={{ display: 'flex', gap: '16px' }}>
              <div style={{ flex: 1 }}>
                <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>Level:</label>
                <select
                  value={courseLevel}
                  onChange={(e) => setCourseLevel(e.target.value)}
                  style={{ width: '100%', padding: '12px', borderRadius: '8px', background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)' }}
                >
                  <option value="Beginner">Beginner</option>
                  <option value="Intermediate">Intermediate</option>
                  <option value="Advanced">Advanced</option>
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>Track:</label>
                <select
                  value={courseTrack}
                  onChange={(e) => setCourseTrack(e.target.value)}
                  style={{ width: '100%', padding: '12px', borderRadius: '8px', background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)' }}
                >
                  <option value="General">General</option>
                  <option value="Backend">Backend</option>
                  <option value="Data Science">Data Science</option>
                  <option value="Frontend">Frontend</option>
                </select>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>PDF File:</label>
              <input
                type="file"
                accept="application/pdf"
                onChange={(e) => setUploadFile(e.target.files[0])}
                style={{ width: '100%', padding: '12px', borderRadius: '8px', background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)' }}
              />
            </div>

            <button
              type="submit"
              disabled={isUploading || !uploadFile}
              style={{ marginTop: '10px', padding: '14px', background: 'var(--accent)', color: 'black', fontWeight: 'bold', fontSize: '16px', borderRadius: '8px', border: 'none', cursor: isUploading || !uploadFile ? 'not-allowed' : 'pointer', opacity: isUploading || !uploadFile ? 0.5 : 1 }}
              aria-label={isUploading ? "Uploading course material" : "Upload Course Material"}
              aria-busy={isUploading}
            >
              Upload & Train AI
            </button>

            {uploadStatus && (
              <div style={{ marginTop: '16px', padding: '16px', background: uploadStatus.includes('Success') ? 'rgba(34, 197, 94, 0.1)' : 'rgba(56, 189, 248, 0.1)', color: uploadStatus.includes('Success') ? '#22c55e' : 'var(--text-bright)', borderRadius: '8px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}>
                {uploadStatus.includes('Success') ? <CheckCircle2 size={18} /> : uploadStatus.includes('Error') ? <XCircle size={18} /> : null} {uploadStatus}
              </div>
            )}
          </form>
        </div>

        {/* Student Progress Section */}
        <div style={{ background: 'var(--surface)', padding: '30px', borderRadius: '12px', border: '1px solid var(--border)', overflowY: 'auto', maxHeight: '680px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
            <h2 style={{ margin: 0, color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '20px' }}>
              <Users size={22} /> Student Roster ({students.length} Total)
            </h2>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <button
                onClick={exportRosterCSV}
                disabled={filteredStudents.length === 0}
                style={{ padding: '6px 12px', background: 'var(--bg)', color: 'var(--text-bright)', border: '1px solid var(--border)', borderRadius: '6px', cursor: filteredStudents.length === 0 ? 'not-allowed' : 'pointer', fontSize: '12px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px', opacity: filteredStudents.length === 0 ? 0.5 : 1 }}
              >
                <Download size={14} /> Export CSV
              </button>
              <button
                onClick={openEmailGrantModal}
                style={{ padding: '6px 12px', background: 'rgba(0, 229, 160, 0.15)', color: 'var(--accent)', border: '1px solid var(--accent)', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '6px' }}
              >
                <Crown size={14} /> Grant Pro
              </button>
            </div>
          </div>

          {/* Search bar */}
          <div style={{ position: 'relative', marginBottom: '20px' }}>
            <Search size={16} color="var(--text-dim)" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
            <input
              type="text"
              placeholder="Search students by name or email..."
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
              style={{ width: '100%', padding: '10px 12px 10px 36px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: '8px', color: 'var(--text)', fontSize: '13px', outline: 'none' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {loadingStudents ? (
              <div style={{ color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: '8px', padding: '20px 0' }}>
                <Activity size={18} style={{ animation: 'spin 1.5s linear infinite' }} /> Loading student roster...
              </div>
            ) : studentsError ? (
              <div style={{ padding: '16px', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid #ef4444', borderRadius: '8px', color: '#fca5a5' }}>
                <div style={{ marginBottom: '8px', fontWeight: 'bold' }}>⚠️ Failed to load students: {studentsError}</div>
                <button
                  onClick={fetchStudents}
                  style={{ padding: '6px 14px', background: 'var(--surface2)', color: 'var(--text)', borderRadius: '6px', border: '1px solid var(--border)', cursor: 'pointer', fontSize: '12px' }}
                >
                  Retry Loading
                </button>
              </div>
            ) : filteredStudents.length === 0 ? (
              <div style={{ color: 'var(--text-dim)', padding: '20px 0', textAlign: 'center' }}>
                {studentSearch ? `No students matching "${studentSearch}"` : 'No registered students found.'}
              </div>
            ) : (
              filteredStudents.map(student => (
                <div key={student.id} style={{ padding: '16px', background: 'var(--bg)', borderRadius: '8px', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                    <div>
                      <div style={{ fontWeight: 'bold', fontSize: '17px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {student.full_name || student.email}
                        {!student.is_active && (
                          <span style={{ background: '#ef4444', color: 'white', padding: '2px 6px', borderRadius: '4px', fontSize: '10px' }}>BLOCKED</span>
                        )}
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-dim)', marginTop: '4px', display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <span>{student.email}</span>
                        {student.subscription?.is_pro ? (
                          <span style={{ color: 'var(--accent)', background: 'rgba(0, 229, 160, 0.1)', border: '1px solid rgba(0, 229, 160, 0.3)', padding: '1px 8px', borderRadius: '12px', fontWeight: 'bold', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <Crown size={12} /> PRO TIER
                          </span>
                        ) : (
                          (!student.subscription?.access_grants || Object.keys(student.subscription.access_grants).length === 0) ? (
                            <span style={{ color: 'var(--text-dim)', background: 'var(--surface)', padding: '1px 8px', borderRadius: '12px', fontSize: '11px' }}>Free Tier</span>
                          ) : null
                        )}
                        {student.subscription?.access_grants && typeof student.subscription.access_grants === 'object' && Object.entries(student.subscription.access_grants).map(([grantKey, expiry]) => {
                          const isExpired = expiry && new Date(expiry) <= new Date();
                          const expiryText = !expiry ? 'Lifetime' : isExpired ? 'Expired' : `until ${new Date(expiry).toLocaleDateString()}`;
                          return (
                            <span
                              key={grantKey}
                              style={{
                                color: isExpired ? '#f87171' : '#38bdf8',
                                background: isExpired ? 'rgba(239, 68, 68, 0.1)' : 'rgba(56, 189, 248, 0.15)',
                                border: `1px solid ${isExpired ? 'rgba(239, 68, 68, 0.3)' : 'rgba(56, 189, 248, 0.4)'}`,
                                padding: '1px 8px',
                                borderRadius: '12px',
                                fontWeight: 'bold',
                                fontSize: '11px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px'
                              }}
                              title={`Grant: ${grantKey} (${expiryText})`}
                            >
                              <Sparkles size={11} /> {grantKey.toUpperCase()} ({expiryText})
                            </span>
                          );
                        })}
                        {student.subscription?.paystack_customer_code && (
                          <span style={{ color: '#059669', background: '#d1fae5', padding: '1px 6px', borderRadius: '4px', fontWeight: 'bold', fontSize: '11px' }}>Paystack</span>
                        )}
                      </div>
                    </div>
                    <div style={{ background: 'rgba(56, 189, 248, 0.2)', color: 'var(--accent)', padding: '4px 8px', borderRadius: '4px', fontSize: '12px', fontWeight: 'bold' }}>
                      {student.level || 'Beginner'} • Lvl {Math.floor((student.xp || 0) / 100) + 1}
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: 'var(--text-dim)', marginBottom: '8px' }}>
                    <span>XP: {student.xp || 0}</span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}><Flame size={14} color="var(--accent3)" /> {student.streak || 0} Day Streak</span>
                  </div>

                  <div style={{ marginTop: '12px', borderTop: '1px solid var(--border)', paddingTop: '12px' }}>
                    <div style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--text-dim)', marginBottom: '6px', textTransform: 'uppercase' }}>Course Progress</div>
                    {student.progress && typeof student.progress === 'object' && Object.keys(student.progress).length > 0 ? (
                      Object.keys(student.progress).map(course => (
                        <div key={course} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '3px' }}>
                          <span>{course}</span>
                          <span style={{ color: 'var(--accent)' }}>
                            {typeof student.progress[course] === 'object' ? (student.progress[course]?.completed_lessons ?? 0) : student.progress[course]} lessons
                          </span>
                        </div>
                      ))
                    ) : (
                      <div style={{ fontSize: '13px', color: 'var(--text-dim)' }}>No active courses yet.</div>
                    )}
                  </div>

                  <div style={{ marginTop: '14px', borderTop: '1px solid var(--border)', paddingTop: '14px', display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    <button
                      onClick={() => openGrantModal(student)}
                      style={{ padding: '6px 14px', background: 'rgba(0, 229, 160, 0.15)', color: 'var(--accent)', border: '1px solid var(--accent)', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '4px' }}
                    >
                      <Crown size={12} /> Grant Access
                    </button>
                    {hasActiveAccess(student) && (
                      <button
                        onClick={() => handleRevokeAccess(student)}
                        style={{ padding: '6px 12px', background: 'rgba(245, 158, 11, 0.12)', color: '#f59e0b', border: '1px solid rgba(245, 158, 11, 0.4)', borderRadius: '6px', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                      >
                        Revoke Access
                      </button>
                    )}
                    <button
                      onClick={() => handleToggleBlock(student.id)}
                      style={{ padding: '6px 12px', background: student.is_active ? 'var(--surface2)' : '#ef4444', color: student.is_active ? '#ef4444' : 'white', borderRadius: '6px', border: '1px solid var(--border)', cursor: 'pointer', fontSize: '12px', fontWeight: 'bold' }}
                    >
                      {student.is_active ? 'Block User' : 'Unblock User'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Modal: Grant Access to Specific User */}
      {grantModalOpen && grantTargetUser && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.8)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000 }}>
          <div style={{ background: 'var(--surface)', padding: '30px', borderRadius: '16px', width: '100%', maxWidth: '500px', border: '1px solid var(--border)', color: 'var(--text-bright)' }}>
            <h2 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: '8px' }}><Crown size={22} color="var(--accent)" /> Grant Access</h2>
            <p style={{ color: 'var(--text-dim)', marginBottom: '20px' }}>
              Student: <strong>{grantTargetUser.full_name || grantTargetUser.email}</strong> ({grantTargetUser.email})
            </p>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>Access Type</label>
              <select value={grantAccessType} onChange={(e) => setGrantAccessType(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '8px', background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)' }}>
                <option value="full_pro">Full Pro (Unlock Everything)</option>
                <option value="track">Specific Track</option>
                <option value="course">Specific Course</option>
              </select>
            </div>

            {grantAccessType !== 'full_pro' && (
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>Target Name ({grantAccessType})</label>
                {grantAccessType === 'track' ? (
                  <select value={grantTargetName} onChange={(e) => setGrantTargetName(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '8px', background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)' }}>
                    <option value="">Select a Track...</option>
                    <option value="Backend">Backend</option>
                    <option value="Frontend">Frontend</option>
                    <option value="Data Science">Data Science</option>
                    <option value="AI Engineering">AI Engineering</option>
                    <option value="Python Core">Python Core</option>
                  </select>
                ) : (
                  <input type="text" placeholder="e.g. Intro to Data Science" value={grantTargetName} onChange={(e) => setGrantTargetName(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '8px', background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)' }} />
                )}
              </div>
            )}

            <div style={{ marginBottom: '24px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>Duration</label>
              <select value={grantDurationMonths} onChange={(e) => setGrantDurationMonths(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '8px', background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)' }}>
                <option value="">Lifetime (No Expiration)</option>
                <option value="1">1 Month</option>
                <option value="2">2 Months</option>
                <option value="3">3 Months</option>
                <option value="6">6 Months</option>
                <option value="12">1 Year</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
              <button onClick={() => setGrantModalOpen(false)} style={{ padding: '10px 20px', background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}>Cancel</button>
              <button onClick={submitGrantPro} disabled={grantAccessType !== 'full_pro' && !grantTargetName} style={{ padding: '10px 20px', background: 'var(--accent)', color: 'black', border: 'none', borderRadius: '8px', cursor: (grantAccessType !== 'full_pro' && !grantTargetName) ? 'not-allowed' : 'pointer', fontWeight: 'bold', opacity: (grantAccessType !== 'full_pro' && !grantTargetName) ? 0.5 : 1 }}>
                Confirm & Grant Access
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Grant Access by Email Directly */}
      {emailGrantModalOpen && (
        <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.8)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000 }}>
          <div style={{ background: 'var(--surface)', padding: '30px', borderRadius: '16px', width: '100%', maxWidth: '500px', border: '1px solid var(--border)', color: 'var(--text-bright)' }}>
            <h2 style={{ marginTop: 0, display: 'flex', alignItems: 'center', gap: '8px' }}><Crown size={22} color="var(--accent)" /> Quick Grant Pro by Email</h2>
            <p style={{ color: 'var(--text-dim)', marginBottom: '20px' }}>Enter the student's registered email address to grant them Pro access.</p>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>Student Email(s) — single or comma/newline-separated for batch</label>
              <textarea
                rows={3}
                placeholder="student@example.com (or paste multiple emails separated by commas or new lines)"
                value={grantEmail}
                onChange={(e) => setGrantEmail(e.target.value)}
                style={{ width: '100%', padding: '12px', borderRadius: '8px', background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)', fontSize: '14px', resize: 'vertical' }}
              />
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>Access Type</label>
              <select value={grantAccessType} onChange={(e) => setGrantAccessType(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '8px', background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)' }}>
                <option value="full_pro">Full Pro (Unlock Everything)</option>
                <option value="track">Specific Track</option>
                <option value="course">Specific Course</option>
              </select>
            </div>

            {grantAccessType !== 'full_pro' && (
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>Target Name ({grantAccessType})</label>
                {grantAccessType === 'track' ? (
                  <select value={grantTargetName} onChange={(e) => setGrantTargetName(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '8px', background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)' }}>
                    <option value="">Select a Track...</option>
                    <option value="Backend">Backend</option>
                    <option value="Frontend">Frontend</option>
                    <option value="Data Science">Data Science</option>
                    <option value="AI Engineering">AI Engineering</option>
                    <option value="Python Core">Python Core</option>
                  </select>
                ) : (
                  <input type="text" placeholder="e.g. Intro to Data Science" value={grantTargetName} onChange={(e) => setGrantTargetName(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '8px', background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)' }} />
                )}
              </div>
            )}

            <div style={{ marginBottom: '24px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold' }}>Duration</label>
              <select value={grantDurationMonths} onChange={(e) => setGrantDurationMonths(e.target.value)} style={{ width: '100%', padding: '10px', borderRadius: '8px', background: 'var(--bg)', color: 'var(--text)', border: '1px solid var(--border)' }}>
                <option value="">Lifetime (No Expiration)</option>
                <option value="1">1 Month</option>
                <option value="2">2 Months</option>
                <option value="3">3 Months</option>
                <option value="6">6 Months</option>
                <option value="12">1 Year</option>
              </select>
            </div>

            <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
              <button onClick={() => setEmailGrantModalOpen(false)} style={{ padding: '10px 20px', background: 'transparent', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}>Cancel</button>
              <button onClick={submitGrantProByEmail} disabled={!grantEmail.trim() || (grantAccessType !== 'full_pro' && !grantTargetName)} style={{ padding: '10px 20px', background: 'linear-gradient(135deg, #00e5a0, #00bcd4)', color: '#0d0f14', border: 'none', borderRadius: '8px', cursor: (!grantEmail.trim() || (grantAccessType !== 'full_pro' && !grantTargetName)) ? 'not-allowed' : 'pointer', fontWeight: 'bold', opacity: (!grantEmail.trim() || (grantAccessType !== 'full_pro' && !grantTargetName)) ? 0.5 : 1 }}>
                Grant Pro to Email
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default TeacherDashboard;
