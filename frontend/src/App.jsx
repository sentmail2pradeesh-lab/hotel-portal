import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'sonner';
import { HotelProvider, useHotel } from './context/HotelContext';
import { Navbar } from './components/Navbar';
import { TopHeader } from './components/TopHeader';
import { Overview } from './components/Overview';
import { Bookings } from './components/Bookings';
import { Expenses } from './components/Expenses';
import { Bills } from './components/Bills';
import { GuestIDCards } from './components/GuestIDCards';
import { SettingsView } from './components/SettingsView';
import { Reports } from './components/Reports';
import { AuthView } from './components/AuthView';
import { BookingModal } from './components/BookingModal';
import { CreateBookingPage } from './components/CreateBookingPage';
import { ConnectingScreen } from './components/ConnectingScreen';
import { CommandPalette } from './components/CommandPalette';
import { TapeChart } from './components/TapeChart/TapeChart';
import { HousekeepingBoard } from './components/Housekeeping/HousekeepingBoard';
import { Lock } from 'lucide-react';

const FeatureRoute = ({ feature, children }) => {
  const { canAccess } = useHotel();
  if (feature && !canAccess(feature)) {
    return <Navigate to="/overview" replace />;
  }
  return children;
};

const AppContent = () => {
  const { 
    isAuthenticated, 
    isAuthLoading, 
    setIsAuthLoading,
    isRegisterOpen,
    isImpersonating,
    currentUser,
    exitImpersonation,
    isBookingModalOpen,
    closeBookingModal,
    bookingModalInitialData
  } = useHotel();

  if (isAuthLoading) {
    return (
      <ConnectingScreen
        onSkipToAuth={() => setIsAuthLoading(false)}
      />
    );
  }

  if (!isAuthenticated) {
    return (
      <>
        <Toaster position="top-right" richColors closeButton theme="dark" />
        <AuthView />
      </>
    );
  }

  return (
    <div className="app-container">
      {/* Global Notifications */}
      <Toaster position="top-right" richColors closeButton theme="dark" />

      {/* Front Desk Universal Command Palette (Ctrl + K) */}
      <CommandPalette />

      <Navbar />
      <div className="app-main-wrapper">
        <TopHeader />
        {isImpersonating && (
          <div className="impersonation-top-banner">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Lock size={16} color="#fb923c" />
              <span>Super Admin View Mode: Currently viewing dashboard as <strong>{currentUser?.name} ({currentUser?.role})</strong></span>
            </div>
            <button 
              onClick={exitImpersonation}
              className="exit-impersonation-btn"
            >
              Exit to Super Admin
            </button>
          </div>
        )}
        {!isRegisterOpen && (
          <div className="register-closed-banner">
            <Lock size={18} />
            <span>
              <strong>Shift Register Closed</strong> — The portal is currently in <strong>View-Only Mode</strong>. Operations & actions (adding/editing/deleting bookings, expenses, statements, and room inventory) are disabled until the register shift is re-opened.
            </span>
          </div>
        )}
        <main className="view-body">
          <Routes>
            <Route path="/" element={<Navigate to="/overview" replace />} />
            <Route path="/overview" element={<Overview />} />
            <Route path="/tape-chart" element={<TapeChart />} />
            <Route path="/housekeeping" element={<HousekeepingBoard />} />
            <Route path="/bookings" element={<FeatureRoute feature="bookings"><Bookings /></FeatureRoute>} />
            <Route path="/create-booking" element={<FeatureRoute feature="bookings"><CreateBookingPage /></FeatureRoute>} />
            <Route path="/expenses" element={<FeatureRoute feature="expenses"><Expenses /></FeatureRoute>} />
            <Route path="/bills" element={<FeatureRoute feature="bills"><Bills /></FeatureRoute>} />
            <Route path="/guest-ids" element={<FeatureRoute feature="guest_ids"><GuestIDCards /></FeatureRoute>} />
            <Route path="/reports" element={<FeatureRoute feature="reports"><Reports /></FeatureRoute>} />
            <Route path="/settings" element={<SettingsView />} />
            <Route path="*" element={<Navigate to="/overview" replace />} />
          </Routes>
        </main>
      </div>

      {isBookingModalOpen && (
        <BookingModal
          isOpen={isBookingModalOpen}
          onClose={closeBookingModal}
          initialData={bookingModalInitialData}
        />
      )}
    </div>
  );
};

export function App() {
  return (
    <HotelProvider>
      <AppContent />
    </HotelProvider>
  );
}

export default App;
