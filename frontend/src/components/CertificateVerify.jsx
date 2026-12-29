import React, { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Award, CheckCircle2, XCircle, Loader2, ArrowLeft } from 'lucide-react';
import PublicNavbar from './PublicNavbar';

const CertificateVerify = () => {
  const [searchParams] = useSearchParams();
  const initialCert = searchParams.get('cert') || '';
  const [certCode, setCertCode] = useState(initialCert);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const verifyCode = async (codeToVerify) => {
    const clean = (codeToVerify || '').trim();
    if (!clean) return;
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch(`/users/certificates/verify/${encodeURIComponent(clean)}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setResult(data);
      } else {
        setError(data.detail || 'Certificate not found or invalid verification code.');
      }
    } catch (e) {
      setError('Network error while verifying certificate.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCert) {
      verifyCode(initialCert);
    }
  }, [initialCert]);

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', color: 'var(--text-bright)' }}>
      <PublicNavbar />
      <div style={{ maxWidth: '640px', margin: '60px auto', padding: '0 20px' }}>
        <Link to="/" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--text-dim)', textDecoration: 'none', marginBottom: '24px', fontSize: '14px' }}>
          <ArrowLeft size={16} /> Back to Home
        </Link>

        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '16px', padding: '32px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '12px' }}>
            <Award size={28} color="var(--accent)" />
            <h1 style={{ margin: 0, fontSize: '24px' }}>Certificate Verification</h1>
          </div>
          <p style={{ color: 'var(--text-dim)', fontSize: '14px', marginBottom: '24px' }}>
            Verify official Digital Era Tech Training &amp; Hub certificates (CAC Reg. No. 9882413).
          </p>

          <form
            onSubmit={(e) => { e.preventDefault(); verifyCode(certCode); }}
            style={{ display: 'flex', gap: '10px', marginBottom: '24px' }}
          >
            <input
              type="text"
              value={certCode}
              onChange={(e) => setCertCode(e.target.value)}
              placeholder="Enter Certificate ID (e.g. DE-2026-...)"
              style={{ flex: 1, padding: '12px 14px', borderRadius: '8px', background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--text)', fontSize: '14px' }}
            />
            <button
              type="submit"
              disabled={loading || !certCode.trim()}
              style={{ padding: '12px 20px', borderRadius: '8px', border: 'none', background: 'var(--accent)', color: '#0d0f14', fontWeight: 'bold', cursor: loading ? 'wait' : 'pointer' }}
            >
              {loading ? <Loader2 size={18} className="spinner" /> : 'Verify'}
            </button>
          </form>

          {result && (
            <div style={{ padding: '20px', borderRadius: '12px', background: 'rgba(0, 229, 160, 0.08)', border: '1px solid rgba(0, 229, 160, 0.35)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--accent)', fontWeight: 'bold', fontSize: '16px', marginBottom: '12px' }}>
                <CheckCircle2 size={20} /> Authentic Digital Era Certificate
              </div>
              <div style={{ display: 'grid', gap: '8px', fontSize: '14px' }}>
                <div><span style={{ color: 'var(--text-dim)' }}>Recipient:</span> <strong>{result.student_name}</strong></div>
                <div><span style={{ color: 'var(--text-dim)' }}>Course Completed:</span> <strong>{result.course_name}</strong></div>
                <div><span style={{ color: 'var(--text-dim)' }}>Verification Code:</span> <code>{result.verification_code}</code></div>
                <div><span style={{ color: 'var(--text-dim)' }}>Issued Date:</span> {result.issued_at ? new Date(result.issued_at).toLocaleDateString() : 'Verified'}</div>
                <div><span style={{ color: 'var(--text-dim)' }}>Issuer:</span> Digital Era Tech Training &amp; Hub (CAC Reg. No. 9882413)</div>
              </div>
            </div>
          )}

          {error && (
            <div style={{ padding: '16px', borderRadius: '12px', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#fca5a5', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px' }}>
              <XCircle size={18} /> {error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default CertificateVerify;
