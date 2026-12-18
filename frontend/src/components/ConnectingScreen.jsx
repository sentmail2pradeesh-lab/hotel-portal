import React, { useEffect, useState } from 'react';
import './LoadingScreen.css';

export const ConnectingScreen = ({ onSkipToAuth }) => {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setSeconds(s => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Emergency safety timeout: after 40 seconds, automatically allow user to proceed to sign in
  useEffect(() => {
    if (seconds >= 40 && onSkipToAuth) {
      onSkipToAuth();
    }
  }, [seconds, onSkipToAuth]);

  const statusText = seconds >= 8
    ? 'Preparing front desk console...'
    : 'Loading workspace...';

  return (
    <div className="loading-screen-backdrop">
      <div className="loading-ambient-glow" />
      <div className="loading-card">
        <div className="loading-emblem-wrap">
          <div className="loading-ring-outer" />
          <div className="loading-logo-tile">
            <img src="/aszen_ventures.jpeg" alt="Aszen Ventures" />
          </div>
        </div>

        <h1 className="loading-brand-name">
          ASZEN <span>VENTURES</span>
        </h1>
        <div className="loading-brand-sub">Hotel Operations Console</div>

        <div className="loading-progress-track">
          <div className="loading-progress-bar" />
        </div>

        <div className="loading-status-row">
          <span className="loading-pulse-dot" />
          <span className="loading-status-text">{statusText}</span>
        </div>
      </div>
    </div>
  );
};
