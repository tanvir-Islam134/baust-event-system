import React from 'react';
import { Link, useNavigate } from 'react-router-dom';

export default function NotFoundPage() {
  const navigate = useNavigate();

  const handleGoBack = () => {
    if (typeof window !== 'undefined' && typeof window.history?.state?.idx === 'number' && window.history.state.idx > 0) {
      navigate(-1);
      return;
    }
    navigate('/');
  };
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center px-4 py-12">
      <div className="max-w-md w-full text-center">
        <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-[#14213D] text-[#FCA311] border border-[#FCA311]/40 font-extrabold text-3xl mb-6 shadow-inner">
          404
        </div>
        <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight sm:text-4xl">
          Page Not Found
        </h1>
        <p className="mt-3 text-sm text-slate-600 leading-relaxed">
          The page you are looking for doesn't exist or has been moved. Check the URL or return back to the campus events portal.
        </p>
        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={handleGoBack}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-[#14213D] hover:bg-[#1e325c] text-white rounded-lg text-sm font-black shadow-md transition cursor-pointer"
          >
            <svg className="w-4 h-4 text-[#FCA311]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M15 19l-7-7 7-7" />
            </svg>
            <span>Back to Previous Page</span>
          </button>
          <Link
            to="/"
            className="w-full sm:w-auto px-6 py-2.5 bg-[#FCA311] hover:bg-[#e5920d] text-[#14213D] rounded-lg text-sm font-black shadow-md shadow-[#FCA311]/20 transition"
          >
            Go Back Home
          </Link>
          <Link
            to="/events"
            className="w-full sm:w-auto px-6 py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg text-sm font-semibold shadow-sm transition"
          >
            Browse Events
          </Link>
        </div>
        <div className="mt-12 text-xs text-slate-400">
          BAUST Event Management System
        </div>
      </div>
    </div>
  );
}

