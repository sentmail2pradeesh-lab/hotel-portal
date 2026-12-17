import { toast } from 'sonner';

/**
 * Enterprise Toast Notification Utility for Front Desk & Management
 * Wraps Sonner toast with consistent hotel styling and duration defaults.
 */

export const showSuccess = (message, description = null) => {
  return toast.success(message, {
    description,
    duration: 4000,
  });
};

export const showError = (message, description = null) => {
  return toast.error(message, {
    description,
    duration: 5000,
  });
};

export const showWarning = (message, description = null) => {
  return toast.warning(message, {
    description,
    duration: 4500,
  });
};

export const showInfo = (message, description = null) => {
  return toast.info(message, {
    description,
    duration: 3500,
  });
};

/**
 * Graceful shim for legacy window.alert calls.
 * Ensures zero blocking modal dialogs freeze the front desk reception UI.
 */
export const initToastShim = () => {
  if (typeof window !== 'undefined') {
    window.alert = (message) => {
      const text = typeof message === 'object' ? JSON.stringify(message) : String(message);
      if (text.toLowerCase().includes('failed') || text.toLowerCase().includes('error')) {
        toast.error(text, { duration: 5000 });
      } else if (text.toLowerCase().includes('closed') || text.toLowerCase().includes('mandatory') || text.toLowerCase().includes('please')) {
        toast.warning(text, { duration: 4500 });
      } else {
        toast.info(text, { duration: 4000 });
      }
    };
  }
};

export { toast };
export default toast;

