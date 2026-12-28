import { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Compass,
  Menu,
  Shield,
  UserCheck,
  X,
} from 'lucide-react';
import { CseHero3D, type CameraPreset } from './CseHero3D';
import type { PortalRoute } from '../lib/types';

interface HomePageProps {
  onNavigate: (route: PortalRoute) => void;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const [preset, setPreset] = useState<CameraPreset>('hero');
  const [cornerOpen, setCornerOpen] = useState(false);

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#070b14] text-slate-100 select-none">
      {/* Full-viewport 3D Computer Science Compute Core */}
      <CseHero3D preset={preset} />

      {/* Subtle directional scrim for crisp readable text contrast over the 3D scene */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(100deg, rgba(7,11,20,0.88) 0%, rgba(7,11,20,0.52) 42%, rgba(7,11,20,0.14) 76%, rgba(7,11,20,0.34) 100%)',
        }}
      />

      {/* Top Bar Contract: 3 clean zones separated by gap-8 */}
      <header className="relative z-20 flex items-center justify-between gap-8 px-6 md:px-12 py-5">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => setPreset('hero')}
          className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded"
        >
          CSE-C
        </button>

        {/* Zone 2: Minimal single-line text links */}
        <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-300">
          <button
            type="button"
            onClick={() => setPreset('hero')}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 ${
              preset === 'hero'
                ? 'text-white border-b border-amber-400'
                : 'hover:text-white border-b border-transparent'
            }`}
          >
            Overview
          </button>
          <button
            type="button"
            onClick={() => setPreset('top')}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 ${
              preset === 'top'
                ? 'text-white border-b border-amber-400'
                : 'hover:text-white border-b border-transparent'
            }`}
          >
            Architecture
          </button>
          <button
            type="button"
            onClick={() => setPreset('detail')}
            className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-0.5 ${
              preset === 'detail'
                ? 'text-white border-b border-amber-400'
                : 'hover:text-white border-b border-transparent'
            }`}
          >
            Core View
          </button>
        </nav>

        {/* Zone 3: Single primary action button (Student Sign In) */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('student-login')}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#070b14] bg-amber-400 hover:bg-amber-300 transition-colors rounded-lg cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            Sign In
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Hero Overlay — left-aligned leaving central & right 3D sculpture completely open */}
      <main className="relative z-10 flex flex-col justify-center min-h-[calc(100vh-148px)] px-6 md:px-12 pb-12 max-w-2xl">
        <p className="text-xs md:text-sm font-medium tracking-wide text-amber-300/90 mb-4">
          Department of Computer Science &amp; Engineering
        </p>

        <h1
          className="font-display text-4xl sm:text-5xl lg:text-[3.75rem] font-semibold tracking-tight leading-[1.08] text-white"
          style={{ textWrap: 'balance' }}
        >
          Welcome to Class CSE-C Connect
        </h1>

        <p className="mt-5 text-base md:text-lg leading-relaxed text-slate-300 max-w-lg">
          One unified communication hub for lecture materials, lab files, and faculty broadcasts.
          Students enter directly with their College ID—no password needed.
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => onNavigate('student-login')}
            className="inline-flex items-center gap-2.5 px-6 py-3.5 text-sm font-semibold text-[#070b14] bg-white hover:bg-slate-100 transition-colors rounded-lg cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            <BookOpen className="w-4 h-4 text-blue-700" />
            Sign In as Student
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {/* Clean unboxed metadata separators (Zero-Pill discipline) */}
        <div className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
          <span className="font-mono-tabular text-slate-300">23X / 24X / 25X</span>
          <span aria-hidden="true">·</span>
          <span>10–12 character College ID</span>
          <span aria-hidden="true">·</span>
          <span>Live faculty updates</span>
        </div>
      </main>

      {/* Bottom-left compact camera preset controls (solid translucent surface, no backdrop-filter over WebGL) */}
      <div className="fixed bottom-6 left-6 md:left-12 z-20 flex items-center gap-1 p-1 rounded-lg bg-[#0c1425]/92 border border-slate-700/80">
        <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 text-xs text-slate-400 whitespace-nowrap shrink-0">
          <Compass className="w-3.5 h-3.5 text-sky-400" />
          View
        </span>
        {(
          [
            { id: 'hero', label: 'Hero' },
            { id: 'top', label: 'Die' },
            { id: 'detail', label: 'Close' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setPreset(item.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              preset === item.id
                ? 'bg-sky-500 text-[#070b14]'
                : 'text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Corner Floating ("Flow") Menu for Faculty & Admin Login (explicitly requested by user) */}
      <div className="fixed bottom-6 right-6 md:right-12 z-30 flex flex-col items-end gap-3">
        {cornerOpen && (
          <div className="flex flex-col gap-2 w-60 p-2 rounded-xl bg-[#0e1729]/96 border border-slate-700 shadow-2xl">
            <button
              type="button"
              onClick={() => {
                setCornerOpen(false);
                onNavigate('faculty-login');
              }}
              className="flex items-center gap-3 w-full px-3.5 py-3 text-left rounded-lg bg-amber-50/10 hover:bg-amber-400/20 border border-amber-300/25 transition-colors cursor-pointer"
            >
              <span className="flex items-center justify-center w-9 h-9 rounded-lg bg-amber-400/20 text-amber-300 shrink-0">
                <UserCheck className="w-4 h-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-white whitespace-nowrap">
                  Faculty Portal
                </span>
                <span className="block text-xs text-slate-300 whitespace-nowrap">
                  ID &amp; Password Login
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setCornerOpen(false);
                onNavigate('admin-login');
              }}
              className="flex items-center gap-3 w-full px-3.5 py-3 text-left rounded-lg bg-sky-50/10 hover:bg-sky-400/20 border border-sky-300/25 transition-colors cursor-pointer"
            >
              <span className="flex items-center justify-center w-9 h-9 rounded-lg bg-sky-400/20 text-sky-300 shrink-0">
                <Shield className="w-4 h-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-white whitespace-nowrap">
                  Admin Console
                </span>
                <span className="block text-xs text-slate-300 whitespace-nowrap">
                  CSE-C Management
                </span>
              </span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setCornerOpen((prev) => !prev)}
          aria-expanded={cornerOpen}
          className="inline-flex items-center gap-2.5 px-4 py-3 text-sm font-semibold rounded-xl bg-[#111c33] hover:bg-[#182847] text-white border border-slate-600/80 shadow-xl transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          {cornerOpen ? (
            <>
              <X className="w-4 h-4 text-amber-300" />
              Close Menu
            </>
          ) : (
            <>
              <Menu className="w-4 h-4 text-amber-300" />
              Faculty &amp; Admin
            </>
          )}
        </button>
      </div>
    </div>
  );
}
