import React from 'react';
import './LoadingScreen.css';

export const AuthLoadingScreen = ({ message }) => {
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
          <span className="loading-status-text">
            {message || 'Signing in to your workspace...'}
          </span>
        </div>
      </div>
    </div>
  );
};
