import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application error boundary caught:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f5f6fa] dark:bg-[#0f1120] p-6">
        <div className="w-full max-w-md rounded-2xl border border-[#e4e7f0] dark:border-[#2a2f52] bg-white dark:bg-[#171a2f] p-6 text-center space-y-4 shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#fef3f2] dark:bg-[#2c191a] text-[#b42318] dark:text-[#fda29b]">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <h1 className="text-lg font-bold text-[#131629] dark:text-[#eef0fa]">
            Something went wrong
          </h1>
          <p className="text-xs text-[#585e7a] dark:text-[#9ba1bf] break-words">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#2f5ee0] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#244ec4] transition-colors"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Reload app</span>
          </button>
        </div>
      </div>
    );
  }
}
