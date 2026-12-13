import { Component } from 'react';

// Without a boundary, any render error unmounts the whole app and leaves a blank white screen.
class ErrorBoundary extends Component {
  state = { error: null };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Unhandled UI error:', error, info?.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 text-center bg-white">
        <h1 className="text-lg font-semibold text-gray-900">Something went wrong</h1>
        <p className="mt-2 text-sm text-gray-500">
          Any unsaved invoice draft may need to be entered again.
        </p>
        <p className="mt-3 text-xs text-gray-400 break-words max-w-full">
          {String(this.state.error?.message || this.state.error)}
        </p>
        <button
          type="button"
          onClick={() => window.location.assign('/dashboard')}
          className="mt-6 px-6 py-3 rounded-xl bg-primary-600 text-white font-medium hover:bg-primary-700"
        >
          Back to Dashboard
        </button>
      </div>
    );
  }
}

export default ErrorBoundary;
