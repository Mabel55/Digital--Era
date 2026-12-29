import React, { useState } from 'react';
import { useAuth } from '../AuthContext';
import { useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { GraduationCap, Rocket, ArrowLeft, Sparkles, LogIn, Award, Target } from 'lucide-react';

const Onboarding = () => {
  const [isLogin, setIsLogin] = useState(false);
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [postSignupStep, setPostSignupStep] = useState(false);
  const [showReferralInput, setShowReferralInput] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [level, setLevel] = useState('Beginner');
  const [goal, setGoal] = useState('get a job');
  const [referralCode, setReferralCode] = useState('');
  const [tosAgreed, setTosAgreed] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  
  const getPasswordStrength = (pw) => {
    if (!pw) return 0;
    let score = 0;
    if (pw.length > 7) score++;
    if (/[A-Z]/.test(pw)) score++;
    if (/[0-9]/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;
    return score;
  };
  const strength = getPasswordStrength(password);
  const strengthColors = ['var(--border)', '#ef4444', '#f59e0b', '#3b82f6', 'var(--accent)'];
  
  const { login, signup, token, refreshUser } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    
    try {
      if (isForgotPassword) {
        const res = await fetch('/users/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email })
        });
        
        let data;
        const text = await res.text();
        if (text && text.trim().startsWith('<')) {
           throw new Error("Server error. Please try again later.");
        }
        try {
           data = JSON.parse(text);
        } catch (e) {
           throw new Error("An error occurred");
        }
        
        if (res.ok) {
          setError(data.message || "If that email exists, a reset link has been sent.");
        } else {
          setError(data.detail || "An error occurred.");
        }
      } else if (isLogin) {
        await login(email, password);
        navigate('/dashboard');
      } else {
        if (!tosAgreed) {
          setError("You must agree to the Terms of Service.");
          setLoading(false);
          return;
        }
        await signup(name, email, password, 'Beginner', 'get a job', referralCode.trim() || null);
        setPostSignupStep(true);
      }
    } catch (err) {
      setError(err.message || "An error occurred");
    } finally {
      setLoading(false);
    }
  };

  const handleSavePreferences = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      localStorage.setItem('de_preferred_level', level);
      const activeToken = token || localStorage.getItem('token');
      if (activeToken) {
        await fetch('/users/me', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${activeToken}`
          },
          body: JSON.stringify({ goal })
        });
        if (refreshUser) refreshUser();
      }
    } catch (err) {
      console.warn('Could not save preferences:', err);
    } finally {
      setLoading(false);
      navigate('/dashboard');
    }
  };

  return (
    <div id="onboarding" className="screen active">
      <Helmet>
        <title>{isLogin ? 'Log In | Digital Era Academy' : 'Enroll Free | Digital Era — Coding School in Lagos'}</title>
        <meta name="description" content={isLogin
          ? 'Log in to continue your Digital Era learning journey. Access your courses, XP, and AI tutor.'
          : 'Enroll free at Digital Era — a coding school in Ikorodu, Lagos. Learn Python, AI and Data Science with hands-on interactive projects.'
        } />
        <link rel="canonical" href="https://digital-era.live/onboarding" />
        <meta property="og:title" content="Enroll at Digital Era | Learn to Code in Lagos" />
        <meta property="og:description" content="Join Digital Era free. Hands-on coding, AI tutoring and certificates. Founded by Arua Mabel Chinasa in Ikorodu, Lagos." />
        <meta property="og:url" content="https://digital-era.live/onboarding" />
        <meta property="og:image" content="https://digital-era.live/og-image.png" />
      </Helmet>
      <div className="onboard-card">
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '20px' }}>
          <div style={{ background: '#ffffff', borderRadius: '12px', padding: '10px 18px', border: '1px solid var(--border)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
            <img
              src="/digital-era-logo.png"
              alt="Digital Era — Learn, Practice, Achieve"
              style={{ height: '64px', width: 'auto', objectFit: 'contain', display: 'block' }}
            />
          </div>
        </div>

        {postSignupStep ? (
          <>
            <div className="onboard-title">Personalize Your Path</div>
            <div className="onboard-sub">
              Account created! Choose your starting level and goal so we can tailor your dashboard.
            </div>
            <form onSubmit={handleSavePreferences}>
              <div className="field-row">
                <label className="field-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Award size={14} /> Experience Level
                </label>
                <select value={level} onChange={(e) => setLevel(e.target.value)} style={{ minHeight: '44px' }}>
                  <option value="Beginner">Beginner</option>
                  <option value="Intermediate">Intermediate</option>
                  <option value="Advanced">Advanced</option>
                </select>
              </div>
              <div className="field-row">
                <label className="field-label" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Target size={14} /> Learning Goal
                </label>
                <select value={goal} onChange={(e) => setGoal(e.target.value)} style={{ minHeight: '44px' }}>
                  <option value="get a job">Get a Job</option>
                  <option value="build projects">Build Projects</option>
                  <option value="learn AI/ML">Learn AI/ML</option>
                  <option value="freelance">Freelance</option>
                </select>
              </div>
              <button type="submit" className="btn-primary" disabled={loading} style={{ minHeight: '44px', marginTop: '8px' }}>
                {loading ? 'Saving...' : 'Continue to Dashboard'}
              </button>
              <button
                type="button"
                className="returning-btn"
                onClick={() => navigate('/dashboard')}
                style={{ marginTop: '12px', minHeight: '44px' }}
              >
                Skip for now
              </button>
            </form>
          </>
        ) : (
          <>
            <div className="onboard-title">{isForgotPassword ? "Reset Password" : (isLogin ? "Welcome Back" : "Create Your Account")}</div>
            <div className="onboard-sub">
              {isForgotPassword ? "Enter your email address to receive a password reset link." : (isLogin ? "Log in to continue your learning path." : "Start learning Python, Software Engineering, and AI.")}
            </div>

            {error && <div style={{ color: error.includes("link has been sent") ? 'var(--accent)' : 'var(--danger)', marginBottom: '16px', fontSize: '13px', textAlign: 'center' }}>{error}</div>}

            {!isForgotPassword && (
              <>
                <button
                  type="button"
                  style={{
                    width: '100%',
                    minHeight: '44px',
                    padding: '10px 14px',
                    background: 'var(--surface2)',
                    border: '1px solid var(--border)',
                    borderRadius: '8px',
                    color: 'var(--text)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '10px',
                    cursor: 'pointer',
                    fontWeight: 600,
                    fontSize: '14px'
                  }}
                >
                  <img src="https://www.svgrepo.com/show/475656/google-color.svg" alt="Google" style={{ width: '18px', height: '18px' }} />
                  Continue with Google
                </button>
                <div className="divider" style={{ margin: '18px 0' }}>
                  <hr /><span>{isLogin ? "or log in with email" : "or sign up with email"}</span><hr />
                </div>
              </>
            )}

            <form onSubmit={handleSubmit}>
              {!isLogin && !isForgotPassword && (
                <div className="field-row">
                  <label className="field-label" htmlFor="signup-name">Full Name</label>
                  <input 
                    id="signup-name"
                    type="text" 
                    placeholder="e.g. Ada Okonkwo" 
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required={!isLogin && !isForgotPassword}
                    style={{ minHeight: '44px' }}
                  />
                </div>
              )}

              <div className="field-row">
                <label className="field-label" htmlFor="auth-email">Email Address</label>
                <input 
                  id="auth-email"
                  type="email" 
                  placeholder="ada@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  style={{ minHeight: '44px' }}
                />
              </div>

              {!isForgotPassword && (
                <div className="field-row">
                  <label className="field-label" htmlFor="auth-password">Password</label>
                  <input 
                    id="auth-password"
                    type="password" 
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    style={{ minHeight: '44px' }}
                  />
                  {!isLogin && password && (
                    <div style={{ marginTop: '8px', display: 'flex', gap: '4px', height: '4px' }}>
                      {[1, 2, 3, 4].map(i => (
                        <div key={i} style={{ flex: 1, background: i <= strength ? strengthColors[strength] : 'var(--surface2)', borderRadius: '2px', transition: 'background 0.3s' }}></div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {!isLogin && !isForgotPassword && (
                <div className="field-row" style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '12px', marginBottom: '16px' }}>
                  <input 
                    type="checkbox" 
                    id="tos"
                    checked={tosAgreed}
                    onChange={(e) => setTosAgreed(e.target.checked)}
                    style={{ width: '18px', height: '18px', minHeight: '18px', margin: 0, cursor: 'pointer', flexShrink: 0 }}
                  />
                  <label htmlFor="tos" style={{ fontSize: '12.5px', color: 'var(--text2)', cursor: 'pointer', lineHeight: 1.4 }}>
                    I agree to the <span style={{ color: 'var(--accent)', textDecoration: 'underline' }}>Terms of Service</span> and <span style={{ color: 'var(--accent)', textDecoration: 'underline' }}>Privacy Policy</span>.
                  </label>
                </div>
              )}

              <button type="submit" className="btn-primary" disabled={loading} style={{ minHeight: '44px' }}>
                {loading ? "Processing..." : (isForgotPassword ? "Send Reset Link" : (isLogin ? "Log In" : <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}><Rocket size={18} /> Create Account</span>))}
              </button>

              {!isLogin && !isForgotPassword && (
                <div style={{ textAlign: 'center', marginTop: '12px' }}>
                  {!showReferralInput ? (
                    <button
                      type="button"
                      onClick={() => setShowReferralInput(true)}
                      style={{ background: 'none', border: 'none', color: 'var(--text2)', fontSize: '13px', cursor: 'pointer', textDecoration: 'underline', minHeight: '36px', padding: '4px 8px' }}
                    >
                      Have a referral code? (Optional)
                    </button>
                  ) : (
                    <div className="field-row" style={{ textAlign: 'left', marginTop: '12px', marginBottom: 0 }}>
                      <label className="field-label" htmlFor="referral-code">Referral Code (Optional)</label>
                      <input 
                        id="referral-code"
                        type="text" 
                        placeholder="Friend's referral code"
                        value={referralCode}
                        onChange={(e) => setReferralCode(e.target.value)}
                        style={{ minHeight: '44px' }}
                      />
                    </div>
                  )}
                </div>
              )}
            </form>

            {isLogin && !isForgotPassword && (
              <div style={{ textAlign: 'center', marginTop: '16px' }}>
                <a href="#" onClick={(e) => { e.preventDefault(); setIsForgotPassword(true); setError(''); }} style={{ color: 'var(--text-muted)', fontSize: '14px', textDecoration: 'none' }}>Forgot Password?</a>
              </div>
            )}

            <div className="divider" style={{ margin: '18px 0' }}>
              <hr /><span>{isForgotPassword ? "Or" : (isLogin ? "New here?" : "Already have an account?")}</span><hr />
            </div>
            
            <button 
              type="button"
              className="returning-btn" 
              style={{ minHeight: '44px' }}
              onClick={() => { 
                if (isForgotPassword) {
                  setIsForgotPassword(false);
                  setIsLogin(true);
                } else {
                  setIsLogin(!isLogin); 
                }
                setError(''); 
              }}
            >
              {isForgotPassword ? <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}><ArrowLeft size={16} /> Back to Login</div> : (isLogin ? <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}><Sparkles size={16} /> Create a new account</div> : <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}><LogIn size={16} /> Log in to existing account</div>)}
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default Onboarding;
