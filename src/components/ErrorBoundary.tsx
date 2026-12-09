import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { formatFriendlyFirebaseError } from '../services/firestoreErrors';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): State {
    return {
      hasError: true,
      message: formatFriendlyFirebaseError(error, 'Terjadi kesalahan tak terduga pada aplikasi SITAB.'),
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('SITAB ErrorBoundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] p-6">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-sm">
            <div className="flex items-start gap-3">
              <AlertCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h2 className="font-display font-bold text-lg text-[#0B1F3A]">Terjadi Gangguan Sistem</h2>
                <p className="text-sm text-slate-600 leading-relaxed">{this.state.message}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#132C52] rounded-lg transition-colors"
            >
              <RefreshCw className="h-4 w-4" />
              Muat Ulang Aplikasi
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
