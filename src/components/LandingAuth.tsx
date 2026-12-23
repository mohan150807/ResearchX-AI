import { FormEvent, useState } from 'react';
import {
  ArrowRight,
  Brain,
  CloudCog,
  Eye,
  EyeOff,
  FlaskConical,
  LineChart,
  Loader2,
  Lock,
  Mail,
  Rocket,
} from 'lucide-react';
import { NeuralMotionCanvas } from './NeuralMotionCanvas';
import { HolographicBrain3D } from './HolographicBrain3D';

interface Props {
  onSignIn: () => void;
  signingIn: boolean;
  authError: string;
}

const HIGHLIGHTS = [
  { label: 'Multi-Agent', sub: 'Intelligence', icon: Brain },
  { label: 'AI-Powered', sub: 'Research', icon: FlaskConical },
  { label: 'Seamless', sub: 'Automation', icon: CloudCog },
  { label: 'Smarter', sub: 'Insights', icon: LineChart },
];

function RXLogoMark() {
  return (
    <svg viewBox="0 0 64 64" className="w-14 h-14 shrink-0" aria-hidden="true">
      <defs>
        <linearGradient id="rx-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#22d3ee" />
          <stop offset="50%" stopColor="#3b82f6" />
          <stop offset="100%" stopColor="#a855f7" />
        </linearGradient>
      </defs>
      <path
        d="M15 12h20c9.2 0 15 4.9 15 12.6 0 6.1-3.7 10.7-9.6 12.1L51 52H39.8l-9.4-14.1H25V52H15V12zm10 9v9.5h8.8c4 0 6.3-1.8 6.3-4.8 0-3-2.3-4.7-6.3-4.7H25z"
        fill="url(#rx-grad)"
      />
      <ellipse
        cx="32"
        cy="33"
        rx="27"
        ry="10"
        transform="rotate(-24 32 33)"
        fill="none"
        stroke="url(#rx-grad)"
        strokeWidth="2.4"
        strokeLinecap="round"
        opacity="0.9"
      />
      <circle cx="53" cy="20" r="2.6" fill="#67e8f9" />
    </svg>
  );
}

function OrbitingAtomIcon() {
  return (
    <div className="relative w-16 h-16 mx-auto mb-3 flex items-center justify-center">
      <div className="absolute inset-0 rounded-full bg-cyan-400/20 blur-xl rx-animate-glow" />
      <svg viewBox="0 0 80 80" className="w-16 h-16 relative z-10" aria-hidden="true">
        <defs>
          <linearGradient id="atom-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#22d3ee" />
            <stop offset="55%" stopColor="#60a5fa" />
            <stop offset="100%" stopColor="#c084fc" />
          </linearGradient>
        </defs>
        <g className="rx-animate-atom">
          <ellipse
            cx="40"
            cy="40"
            rx="30"
            ry="11"
            fill="none"
            stroke="url(#atom-grad)"
            strokeWidth="2.2"
          />
          <circle cx="70" cy="40" r="3" fill="#67e8f9" />
        </g>
        <g className="rx-animate-atom-fast">
          <ellipse
            cx="40"
            cy="40"
            rx="30"
            ry="11"
            transform="rotate(60 40 40)"
            fill="none"
            stroke="url(#atom-grad)"
            strokeWidth="2.2"
            opacity="0.9"
          />
          <ellipse
            cx="40"
            cy="40"
            rx="30"
            ry="11"
            transform="rotate(-60 40 40)"
            fill="none"
            stroke="url(#atom-grad)"
            strokeWidth="2.2"
            opacity="0.9"
          />
        </g>
        <circle cx="40" cy="40" r="6" fill="url(#atom-grad)" />
        <circle cx="40" cy="40" r="2.8" fill="#ffffff" />
      </svg>
    </div>
  );
}

export function LandingAuth({ onSignIn, signingIn, authError }: Props) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [providerNotice, setProviderNotice] = useState('');

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    setProviderNotice(
      'This workspace uses Google Sign-In for instant verified access. Click "Continue with Google" below to enter.'
    );
  };

  return (
    <div className="min-h-screen bg-[#020617] text-slate-100">
      {/* Full-Viewport Futuristic Animated Login Portal */}
      <section className="relative min-h-screen w-full overflow-hidden flex flex-col justify-between">
        {/* Layer 1: Newly attached login background image with subtle ambient breathing */}
        <div className="absolute inset-0 overflow-hidden bg-[#020617]">
          <img
            src="/assets/aistudio/Screenshot_2026-12-22_191628_26340080.png"
            alt="ResearchX AI futuristic neural science laboratory background"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center rx-animate-bg opacity-85"
          />
          {/* Balanced scrim keeping pedestal, DNA & space horizon rich while eliminating baked-in static card/text collision */}
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 30% 42% at 47% 48%, rgba(2,10,32,0.72) 0%, rgba(3,9,28,0.52) 55%, rgba(2,6,23,0.92) 100%)',
            }}
          />
          <div className="absolute inset-y-0 left-0 w-full lg:w-[40%] bg-gradient-to-r from-[#020617]/95 via-[#030a24]/85 to-transparent" />
          <div className="absolute inset-y-0 right-0 w-full lg:w-[42%] bg-gradient-to-l from-[#020617]/97 via-[#030922]/92 to-transparent" />
        </div>

        {/* Layer 2: Live 3D Holographic Rotating Brain (Three.js WebGL) — single shared instance */}
        <div
          aria-hidden="true"
          className="pointer-events-none flex items-center justify-center absolute inset-0 max-lg:top-64 max-lg:bottom-auto max-lg:h-72"
        >
          <div className="relative w-64 h-64 lg:w-[460px] lg:h-[460px] lg:-translate-x-[5%] lg:-translate-y-[2%]">
            <div className="absolute inset-8 lg:inset-12 rounded-full bg-cyan-500/18 blur-3xl rx-animate-glow" />
            <HolographicBrain3D />
          </div>
        </div>

        {/* Layer 3: Interactive Canvas Neural Particles & DNA Helix Shimmer */}
        <NeuralMotionCanvas />

        {/* Layer 4: Subtle moving horizon light sweep */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/3 left-0 right-0 h-px bg-gradient-to-r from-transparent via-cyan-400/40 to-transparent rx-animate-beam"
        />

        {/* Layer 5: Foreground Content Grid */}
        <div className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-6 py-10 lg:py-14 grid lg:grid-cols-12 gap-10 lg:gap-6 items-center">
          {/* Left Branding & Capabilities */}
          <div className="lg:col-span-5 flex flex-col justify-center">
            <div className="flex items-center gap-4 mb-2 rx-animate-float">
              <RXLogoMark />
              <div>
                <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight leading-none">
                  <span className="text-white">ResearchX </span>
                  <span className="bg-gradient-to-r from-cyan-400 via-blue-400 to-purple-400 bg-clip-text text-transparent">
                    AI
                  </span>
                </h1>
                <p className="text-sm sm:text-base text-slate-300 tracking-wide mt-1.5">
                  Discover. Research. Innovate.
                </p>
              </div>
            </div>

            <div className="h-px w-64 bg-gradient-to-r from-cyan-400/60 via-blue-400/40 to-transparent my-6" />

            <p className="font-display text-xl sm:text-2xl font-medium text-white leading-snug max-w-md mb-8">
              Powering the Next Era of Scientific Research with{' '}
              <span className="text-cyan-400 font-semibold">AI</span>
            </p>

            {/* 4 Capability Icons separated by crisp vertical hairlines */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-5 max-w-lg mb-8">
              {HIGHLIGHTS.map((item, idx) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.label}
                    className={`flex flex-col items-center text-center px-2 ${
                      idx > 0 ? 'sm:border-l sm:border-slate-500/40' : ''
                    }`}
                  >
                    <Icon className="w-7 h-7 text-cyan-300 mb-2 drop-shadow-[0_0_8px_rgba(34,211,238,0.45)]" />
                    <span className="text-[11px] font-medium text-slate-200 leading-tight">
                      {item.label}
                      <br />
                      <span className="text-slate-400 font-normal">{item.sub}</span>
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="inline-flex items-center gap-3 self-start px-5 py-2 rounded-full border border-cyan-400/25 bg-slate-950/55 backdrop-blur-md text-[11px] tracking-[0.2em] font-medium text-cyan-100/90">
              <span>RESEARCH</span>
              <span className="text-cyan-400">·</span>
              <span>AUTOMATE</span>
              <span className="text-cyan-400">·</span>
              <span>DISCOVER</span>
            </div>
          </div>

          {/* Center Breathing Window for Live 3D Holographic Brain */}
          <div className="hidden lg:block lg:col-span-3" aria-hidden="true" />

          {/* Right Glowing Login Card (opaque rgba surface to keep WebGL crisp and stall-free) */}
          <div className="lg:col-span-4 w-full max-w-[400px] mx-auto lg:ml-auto lg:mr-0">
            <div className="p-[1.5px] rounded-2xl bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-500 shadow-[0_0_45px_rgba(56,189,248,0.28)]">
              <div className="rounded-[14.5px] bg-[#060f2b]/92 px-7 py-8">
                <OrbitingAtomIcon />

                <h2 className="font-display text-xl font-bold text-center text-white mb-1">
                  Welcome to{' '}
                  <span className="bg-gradient-to-r from-cyan-300 to-purple-400 bg-clip-text text-transparent">
                    ResearchX AI
                  </span>
                </h2>
                <p className="text-xs text-slate-300/85 text-center mb-6">
                  Sign in to continue your research journey
                </p>

                <form onSubmit={handleFormSubmit} className="space-y-3.5">
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Email Address"
                      aria-label="Email Address"
                      className="w-full pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-slate-400 bg-[#0d193d]/80 border border-slate-600/60 rounded-lg focus:outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/20 transition-colors"
                    />
                  </div>

                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password"
                      aria-label="Password"
                      className="w-full pl-10 pr-10 py-2.5 text-sm text-white placeholder:text-slate-400 bg-[#0d193d]/80 border border-slate-600/60 rounded-lg focus:outline-none focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/20 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-cyan-300 transition-colors cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-0.5">
                    <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={remember}
                        onChange={(e) => setRemember(e.target.checked)}
                        className="w-3.5 h-3.5 rounded accent-cyan-400"
                      />
                      Remember me
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setProviderNotice(
                          'Use Google Sign-In below to access your account without managing a separate password.'
                        )
                      }
                      className="text-cyan-400 hover:text-cyan-300 transition-colors cursor-pointer"
                    >
                      Forgot Password?
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={onSignIn}
                    disabled={signingIn}
                    className="w-full mt-1 py-2.5 px-4 rounded-lg text-sm font-semibold text-white bg-gradient-to-r from-cyan-400 via-blue-500 to-purple-500 hover:from-cyan-300 hover:via-blue-400 hover:to-purple-400 disabled:opacity-60 shadow-[0_0_24px_rgba(56,189,248,0.35)] transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {signingIn ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Signing In...
                      </>
                    ) : (
                      <>
                        <Rocket className="w-4 h-4" />
                        <span>Sign In with Google</span>
                        <ArrowRight className="w-4 h-4 ml-auto" />
                      </>
                    )}
                  </button>
                </form>

                {(authError || providerNotice) && (
                  <p
                    className={`mt-3.5 text-xs rounded-lg px-3 py-2 border ${
                      authError
                        ? 'text-rose-200 bg-rose-950/60 border-rose-500/40'
                        : 'text-cyan-100 bg-cyan-950/50 border-cyan-400/30'
                    }`}
                  >
                    {authError || providerNotice}
                  </p>
                )}

                <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
                  <div className="h-px flex-1 bg-slate-700/80" />
                  <span>or continue with</span>
                  <div className="h-px flex-1 bg-slate-700/80" />
                </div>

                {/* Single clean Google SSO button matching the portal style */}
                <div className="flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={onSignIn}
                    disabled={signingIn}
                    className="w-full py-2.5 px-4 rounded-lg bg-[#0d193d]/90 hover:bg-[#132455] border border-slate-600/60 text-xs font-medium text-slate-100 flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                      <path
                        fill="#EA4335"
                        d="M12 10.2v3.9h5.4c-.2 1.2-1.4 3.6-5.4 3.6-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.2 14.6 2.3 12 2.3 6.6 2.3 2.3 6.6 2.3 12s4.3 9.7 9.7 9.7c5.6 0 9.3-3.9 9.3-9.5 0-.6-.1-1.1-.2-1.6H12z"
                      />
                    </svg>
                    <span>Google Workspace Account</span>
                  </button>
                </div>

                <p className="mt-5 text-center text-xs text-slate-400">
                  New researcher?{' '}
                  <button
                    type="button"
                    onClick={onSignIn}
                    disabled={signingIn}
                    className="text-cyan-400 font-medium hover:text-cyan-300 cursor-pointer"
                  >
                    Create account with Google
                  </button>
                </p>
              </div>
            </div>
          </div>
        </div>

      </section>
    </div>
  );
}
