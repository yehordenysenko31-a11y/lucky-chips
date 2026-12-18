// Lucky Chips 2.0 — hand-drawn SVG art components (no emoji, no external assets).
// Every component is self-contained; gradient ids are namespaced per instance.
import React, { useId } from 'react';

function useUid() {
  return useId().replace(/[^a-zA-Z0-9]/g, '');
}
const polar = (cx: number, cy: number, r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
};
const anim = (origin = 'center'): React.CSSProperties => ({
  transformBox: 'fill-box',
  transformOrigin: origin,
});

/* ============================== SLOT SYMBOLS ============================== */

export type SlotSymbolName =
  | 'seven_red' | 'seven_gold' | 'cherry' | 'lemon' | 'bell' | 'bar'
  | 'diamond' | 'horseshoe' | 'wild' | 'scatter' | 'moon' | 'star'
  | 'gem_purple' | 'crown';

function Seven({ u, c1, c2, c3 }: { u: string; c1: string; c2: string; c3: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${u}s`} x1="0" y1="0" x2="0.35" y2="1">
          <stop offset="0" stopColor={c1} /><stop offset="0.45" stopColor={c2} />
          <stop offset="0.55" stopColor={c3} /><stop offset="1" stopColor={c2} />
        </linearGradient>
      </defs>
      <ellipse cx="50" cy="90" rx="26" ry="5" fill="#000" opacity="0.35" />
      <text x="52" y="86" textAnchor="middle" fontFamily="Georgia,'Times New Roman',serif"
        fontWeight="900" fontSize="88" fill="#000" opacity="0.45">7</text>
      <text x="50" y="83" textAnchor="middle" fontFamily="Georgia,'Times New Roman',serif"
        fontWeight="900" fontSize="88" fill={`url(#${u}s)`} stroke="#3a2403" strokeWidth="2.5">7</text>
      <path d="M28 14 L72 14 L66 24 L38 24 Z" fill="#fff" opacity="0.35" />
      <circle cx="74" cy="18" r="2.4" fill="#fff" opacity="0.9" />
      <path d="M74 11 L76 16 L81 18 L76 20 L74 25 L72 20 L67 18 L72 16 Z" fill="#fff" opacity="0.85" />
    </>
  );
}

function GemShape({ u, c1, c2, c3, edge }: { u: string; c1: string; c2: string; c3: string; edge: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${u}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={c1} /><stop offset="0.5" stopColor={c2} /><stop offset="1" stopColor={c3} />
        </linearGradient>
      </defs>
      <ellipse cx="50" cy="90" rx="24" ry="4.5" fill="#000" opacity="0.35" />
      <polygon points="26,30 74,30 88,48 50,88 12,48" fill={`url(#${u}g)`} stroke={edge} strokeWidth="2" strokeLinejoin="round" />
      <polygon points="26,30 42,30 34,48 12,48" fill="#fff" opacity="0.28" />
      <polygon points="42,30 58,30 62,48 38,48" fill="#fff" opacity="0.16" />
      <polygon points="58,30 74,30 88,48 62,48" fill="#000" opacity="0.14" />
      <polygon points="12,48 38,48 50,88" fill="#fff" opacity="0.10" />
      <polygon points="62,48 88,48 50,88" fill="#000" opacity="0.18" />
      <polyline points="12,48 88,48" stroke={edge} strokeWidth="1.4" opacity="0.7" fill="none" />
      <polyline points="26,30 38,48 50,88 62,48 74,30" stroke={edge} strokeWidth="1.2" opacity="0.55" fill="none" />
      <path d="M30 20 l1.8 4.6 L36.5 26 l-4.7 1.6 L30 32 l-1.8-4.4 L23.5 26 l4.7-1.4 Z" fill="#fff" opacity="0.95" />
    </>
  );
}

export function SlotSymbol({ symbol, size = 64 }: { symbol: SlotSymbolName | string; size?: number }) {
  const u = useUid();
  let body: React.ReactNode = null;
  switch (symbol) {
    case 'seven_red':
      body = <Seven u={u} c1="#ffb3a0" c2="#e0231c" c3="#8f0f14" />; break;
    case 'seven_gold':
      body = <Seven u={u} c1="#fff3b0" c2="#f5b921" c3="#9a6206" />; break;
    case 'cherry':
      body = (
        <>
          <defs>
            <radialGradient id={`${u}c`} cx="0.35" cy="0.3" r="0.9">
              <stop offset="0" stopColor="#ff9d9d" /><stop offset="0.35" stopColor="#e8262f" /><stop offset="1" stopColor="#7d0a18" />
            </radialGradient>
            <linearGradient id={`${u}l`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#7ee787" /><stop offset="1" stopColor="#177245" />
            </linearGradient>
          </defs>
          <ellipse cx="50" cy="92" rx="28" ry="4.5" fill="#000" opacity="0.35" />
          <path d="M62 14 C50 30 40 44 34 60 M62 14 C64 34 66 48 68 62" stroke="#4a7c2f" strokeWidth="3.4" fill="none" strokeLinecap="round" />
          <path d="M62 14 C74 4 90 6 94 10 C88 22 72 26 62 18 Z" fill={`url(#${u}l)`} stroke="#0f5132" strokeWidth="1.6" />
          <path d="M65 15 C76 11 86 10 92 10" stroke="#0f5132" strokeWidth="1.4" fill="none" opacity="0.6" />
          <circle cx="68" cy="72" r="19" fill={`url(#${u}c)`} stroke="#5d0711" strokeWidth="1.8" />
          <circle cx="33" cy="74" r="17" fill={`url(#${u}c)`} stroke="#5d0711" strokeWidth="1.8" />
          <ellipse cx="60" cy="63" rx="6" ry="4" fill="#fff" opacity="0.75" transform="rotate(-25 60 63)" />
          <ellipse cx="26" cy="66" rx="5" ry="3.4" fill="#fff" opacity="0.75" transform="rotate(-25 26 66)" />
        </>
      ); break;
    case 'lemon':
      body = (
        <>
          <defs>
            <radialGradient id={`${u}c`} cx="0.38" cy="0.32" r="0.95">
              <stop offset="0" stopColor="#fff9b8" /><stop offset="0.45" stopColor="#ffd92e" /><stop offset="1" stopColor="#d99a06" />
            </radialGradient>
            <linearGradient id={`${u}l`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#8be08a" /><stop offset="1" stopColor="#1c7a45" />
            </linearGradient>
          </defs>
          <ellipse cx="50" cy="90" rx="28" ry="4.5" fill="#000" opacity="0.35" />
          <path d="M58 26 C68 12 86 10 92 14 C88 28 72 34 60 32 Z" fill={`url(#${u}l)`} stroke="#0f5132" strokeWidth="1.6" />
          <g transform="rotate(-24 50 58)">
            <path d="M14 58 C14 40 30 30 50 30 C70 30 86 40 86 58 C86 76 70 86 50 86 C30 86 14 76 14 58 Z"
              fill={`url(#${u}c)`} stroke="#a86e04" strokeWidth="2" />
            <circle cx="15" cy="58" r="4.5" fill="#f2c414" stroke="#a86e04" strokeWidth="1.4" />
            <circle cx="85" cy="58" r="4.5" fill="#f2c414" stroke="#a86e04" strokeWidth="1.4" />
            <ellipse cx="38" cy="46" rx="13" ry="6" fill="#fff" opacity="0.45" transform="rotate(-14 38 46)" />
            {[[34, 66], [48, 74], [62, 64], [56, 44], [70, 54], [28, 54]].map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r="1.5" fill="#c98a04" opacity="0.55" />
            ))}
          </g>
        </>
      ); break;
    case 'bell':
      body = (
        <>
          <defs>
            <linearGradient id={`${u}c`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#8a5a05" /><stop offset="0.28" stopColor="#ffd95e" />
              <stop offset="0.52" stopColor="#fff3b0" /><stop offset="0.78" stopColor="#e8a812" /><stop offset="1" stopColor="#7c4d04" />
            </linearGradient>
          </defs>
          <ellipse cx="50" cy="92" rx="26" ry="4.5" fill="#000" opacity="0.35" />
          <circle cx="50" cy="16" r="7" fill="none" stroke="#c98a04" strokeWidth="4" />
          <path d="M50 20 C34 20 28 34 28 50 C28 64 22 72 16 78 L84 78 C78 72 72 64 72 50 C72 34 66 20 50 20 Z"
            fill={`url(#${u}c)`} stroke="#6e4503" strokeWidth="2" />
          <path d="M36 30 C32 40 32 58 36 70" stroke="#fff" strokeWidth="5" fill="none" opacity="0.5" strokeLinecap="round" />
          <rect x="14" y="76" width="72" height="8" rx="4" fill={`url(#${u}c)`} stroke="#6e4503" strokeWidth="2" />
          <circle cx="50" cy="89" r="6.5" fill="#b97e08" stroke="#6e4503" strokeWidth="1.8" />
          <circle cx="48" cy="87" r="2" fill="#ffe9a3" />
        </>
      ); break;
    case 'bar':
      body = (
        <>
          <defs>
            <linearGradient id={`${u}c`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#3c3f4a" /><stop offset="0.5" stopColor="#14151c" /><stop offset="1" stopColor="#262833" />
            </linearGradient>
            <linearGradient id={`${u}g`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff3b0" /><stop offset="0.5" stopColor="#f5b921" /><stop offset="1" stopColor="#9a6206" />
            </linearGradient>
          </defs>
          <ellipse cx="50" cy="84" rx="34" ry="5" fill="#000" opacity="0.4" />
          <rect x="8" y="26" width="84" height="50" rx="9" fill={`url(#${u}c)`} stroke={`url(#${u}g)`} strokeWidth="3.5" />
          <rect x="14" y="32" width="72" height="38" rx="6" fill="none" stroke="#f5b921" strokeWidth="1" opacity="0.55" />
          <text x="50" y="65" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="900" fontSize="31"
            letterSpacing="3" fill={`url(#${u}g)`}>BAR</text>
          <path d="M12 30 L88 30 L80 40 L20 40 Z" fill="#fff" opacity="0.10" />
        </>
      ); break;
    case 'diamond':
      body = <GemShape u={u} c1="#d8fbff" c2="#4fd8f2" c3="#0e7fb8" edge="#075e8c" />; break;
    case 'gem_purple':
      body = <GemShape u={u} c1="#f3d8ff" c2="#b45cf0" c3="#5e17a8" edge="#3d0a73" />; break;
    case 'horseshoe':
      body = (
        <>
          <defs>
            <linearGradient id={`${u}c`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#fff3b0" /><stop offset="0.5" stopColor="#e8a812" /><stop offset="1" stopColor="#8a5a05" />
            </linearGradient>
          </defs>
          <ellipse cx="50" cy="92" rx="26" ry="4.5" fill="#000" opacity="0.35" />
          <path d="M24 88 L24 46 C24 24 36 12 50 12 C64 12 76 24 76 46 L76 88 L60 88 L60 46 C60 34 56 28 50 28 C44 28 40 34 40 46 L40 88 Z"
            fill={`url(#${u}c)`} stroke="#6e4503" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M29 82 L29 46 C29 30 38 18 50 17" stroke="#fff8d6" strokeWidth="4" fill="none" opacity="0.65" strokeLinecap="round" />
          {[[32, 78], [32, 60], [36, 40], [50, 20], [64, 40], [68, 60], [68, 78]].map(([x, y], i) => (
            <g key={i}><circle cx={x} cy={y} r="3.4" fill="#5d3c03" /><circle cx={x - 1} cy={y - 1} r="1.2" fill="#ffe9a3" /></g>
          ))}
        </>
      ); break;
    case 'wild':
    case 'scatter': {
      const wild = symbol === 'wild';
      const pts = Array.from({ length: 24 }, (_, i) => {
        const r = i % 2 ? 34 : 46;
        const [x, y] = polar(50, 50, r, i * 15);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ');
      body = (
        <>
          <defs>
            <radialGradient id={`${u}c`} cx="0.4" cy="0.35" r="0.95">
              <stop offset="0" stopColor={wild ? '#e9b8ff' : '#b8fff0'} />
              <stop offset="0.55" stopColor={wild ? '#9333ea' : '#0d9488'} />
              <stop offset="1" stopColor={wild ? '#4c1d95' : '#064e4a'} />
            </radialGradient>
            <linearGradient id={`${u}g`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff3b0" /><stop offset="1" stopColor="#c98a04" />
            </linearGradient>
          </defs>
          <ellipse cx="50" cy="94" rx="28" ry="4" fill="#000" opacity="0.35" />
          <polygon points={pts} fill={`url(#${u}c)`} stroke={`url(#${u}g)`} strokeWidth="2.6" strokeLinejoin="round" />
          <circle cx="50" cy="50" r="29" fill="#000" opacity="0.28" />
          <circle cx="50" cy="50" r="29" fill="none" stroke="#ffe9a3" strokeWidth="1.4" strokeDasharray="3 4" opacity="0.9" />
          <text x="50" y={wild ? 59 : 57} textAnchor="middle" fontFamily="Georgia,serif" fontWeight="900"
            fontSize={wild ? 21 : 13.5} letterSpacing="1" fill={`url(#${u}g)`} stroke="#2a1a02" strokeWidth="0.7">
            {wild ? 'WILD' : 'SCATTER'}
          </text>
          <path d="M50 24 l2 4.4 4.8.6 -3.5 3.3.9 4.7 -4.2-2.3 -4.2 2.3.9-4.7 -3.5-3.3 4.8-.6Z" fill="#ffe9a3" />
        </>
      ); break;
    }
    case 'moon':
      body = (
        <>
          <defs>
            <radialGradient id={`${u}c`} cx="0.35" cy="0.3" r="1">
              <stop offset="0" stopColor="#fffbe0" /><stop offset="0.55" stopColor="#f7d774" /><stop offset="1" stopColor="#c98a04" />
            </radialGradient>
          </defs>
          <ellipse cx="50" cy="92" rx="24" ry="4.5" fill="#000" opacity="0.35" />
          <path d="M68 8 C44 14 28 32 28 52 C28 72 44 88 68 92 C52 80 44 68 44 50 C44 32 52 18 68 8 Z"
            fill={`url(#${u}c)`} stroke="#8a5a05" strokeWidth="2" strokeLinejoin="round" />
          <circle cx="40" cy="42" r="4" fill="#d9a91f" opacity="0.7" />
          <circle cx="36" cy="62" r="3" fill="#d9a91f" opacity="0.7" />
          <circle cx="46" cy="76" r="2.4" fill="#d9a91f" opacity="0.6" />
          <path d="M76 26 l2.4 5.6 6 .7 -4.4 4.1 1.2 5.9 -5.2-3 -5.2 3 1.2-5.9 -4.4-4.1 6-.7Z" fill="#ffe9a3" stroke="#c98a04" strokeWidth="1" />
          <path d="M84 58 l1.6 3.8 4.1.5 -3 2.8.8 4 -3.5-2 -3.5 2 .8-4 -3-2.8 4.1-.5Z" fill="#fff3b0" />
        </>
      ); break;
    case 'star': {
      const pts = Array.from({ length: 10 }, (_, i) => {
        const [x, y] = polar(50, 52, i % 2 ? 19 : 44, i * 36);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ');
      body = (
        <>
          <defs>
            <radialGradient id={`${u}c`} cx="0.42" cy="0.35" r="0.95">
              <stop offset="0" stopColor="#fffbe0" /><stop offset="0.5" stopColor="#ffd92e" /><stop offset="1" stopColor="#d98a06" />
            </radialGradient>
          </defs>
          <ellipse cx="50" cy="93" rx="26" ry="4.5" fill="#000" opacity="0.35" />
          <polygon points={pts} fill={`url(#${u}c)`} stroke="#8a5a05" strokeWidth="2.4" strokeLinejoin="round" />
          <polygon points={pts} fill="none" stroke="#fff8d6" strokeWidth="1" opacity="0.6" transform="translate(50 52) scale(0.78) translate(-50 -52)" />
          <circle cx="50" cy="52" r="6" fill="#fff3b0" stroke="#c98a04" strokeWidth="1.4" />
          <ellipse cx="40" cy="34" rx="7" ry="3.4" fill="#fff" opacity="0.55" transform="rotate(-30 40 34)" />
        </>
      ); break;
    }
    case 'crown':
      body = (
        <>
          <defs>
            <linearGradient id={`${u}c`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff3b0" /><stop offset="0.5" stopColor="#f5b921" /><stop offset="1" stopColor="#9a6206" />
            </linearGradient>
          </defs>
          <ellipse cx="50" cy="90" rx="32" ry="5" fill="#000" opacity="0.35" />
          <path d="M12 76 L8 30 L34 52 L50 20 L66 52 L92 30 L88 76 Z" fill={`url(#${u}c)`}
            stroke="#6e4503" strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M16 70 L14 40 L34 58 L50 32 L66 58 L86 40 L84 70 Z" fill="#000" opacity="0.10" />
          <rect x="12" y="74" width="76" height="11" rx="4" fill={`url(#${u}c)`} stroke="#6e4503" strokeWidth="2.2" />
          <circle cx="8" cy="27" r="5.5" fill="#ffd95e" stroke="#6e4503" strokeWidth="1.8" />
          <circle cx="50" cy="17" r="6.5" fill="#ffd95e" stroke="#6e4503" strokeWidth="1.8" />
          <circle cx="92" cy="27" r="5.5" fill="#ffd95e" stroke="#6e4503" strokeWidth="1.8" />
          <polygon points="50,50 57,61 50,72 43,61" fill="#e8262f" stroke="#7d0a18" strokeWidth="1.4" />
          <circle cx="28" cy="64" r="4.6" fill="#2563eb" stroke="#123a7d" strokeWidth="1.3" />
          <circle cx="72" cy="64" r="4.6" fill="#16a34a" stroke="#0c5c2a" strokeWidth="1.3" />
          {[24, 38, 50, 62, 76].map((x, i) => <circle key={i} cx={x} cy="79.5" r="2.2" fill="#7c4d04" />)}
        </>
      ); break;
    default:
      body = <Seven u={u} c1="#fff3b0" c2="#f5b921" c3="#9a6206" />;
  }
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={String(symbol)}>
      {body}
    </svg>
  );
}

/* ============================== PLAYING CARD ============================== */

export type Suit = 'spades' | 'hearts' | 'diamonds' | 'clubs';
const SUIT_MAP: Record<string, Suit> = {
  '♠': 'spades', '♥': 'hearts', '♦': 'diamonds', '♣': 'clubs',
  spades: 'spades', hearts: 'hearts', diamonds: 'diamonds', clubs: 'clubs',
  spade: 'spades', heart: 'hearts', diamond: 'diamonds', club: 'clubs',
};
export const suitColor = (s: Suit) => (s === 'hearts' || s === 'diamonds' ? '#c0142e' : '#1b1e2a');

/** Suit glyph centred at (0,0), roughly 20x20 units. */
function SuitGlyph({ suit, fill }: { suit: Suit; fill: string }) {
  switch (suit) {
    case 'hearts':
      return <path d="M0 9 C-11 0 -10 -9 -5 -9 C-2 -9 0 -6.5 0 -4.5 C0 -6.5 2 -9 5 -9 C10 -9 11 0 0 9 Z" fill={fill} />;
    case 'diamonds':
      return <polygon points="0,-10 7,0 0,10 -7,0" fill={fill} />;
    case 'clubs':
      return (
        <g fill={fill}>
          <circle cx="0" cy="-5" r="5" /><circle cx="-5" cy="2.5" r="5" /><circle cx="5" cy="2.5" r="5" />
          <path d="M-1.6 3 L1.6 3 L3.4 10 L-3.4 10 Z" />
        </g>
      );
    default:
      return (
        <g fill={fill}>
          <path d="M0 -10 C6 -3 10 1 10 4.5 C10 8 6.5 9.5 3.4 8.4 C2.2 8 1.2 7.2 0.6 6.2 L2.8 10 L-2.8 10 L-0.6 6.2 C-1.2 7.2 -2.2 8 -3.4 8.4 C-6.5 9.5 -10 8 -10 4.5 C-10 1 -6 -3 0 -10 Z" />
        </g>
      );
  }
}

const PIPS: Record<string, [number, number, boolean?][]> = {
  '2': [[50, 30], [50, 110, true]],
  '3': [[50, 30], [50, 70], [50, 110, true]],
  '4': [[34, 30], [66, 30], [34, 110, true], [66, 110, true]],
  '5': [[34, 30], [66, 30], [50, 70], [34, 110, true], [66, 110, true]],
  '6': [[34, 30], [66, 30], [34, 70], [66, 70], [34, 110, true], [66, 110, true]],
  '7': [[34, 28], [66, 28], [50, 49], [34, 70], [66, 70], [34, 112, true], [66, 112, true]],
  '8': [[34, 28], [66, 28], [50, 49], [34, 70], [66, 70], [50, 91, true], [34, 112, true], [66, 112, true]],
  '9': [[34, 26], [66, 26], [34, 55], [66, 55], [50, 70], [34, 85, true], [66, 85, true], [34, 114, true], [66, 114, true]],
  '10': [[34, 25], [66, 25], [50, 40], [34, 55], [66, 55], [34, 85, true], [66, 85, true], [50, 100, true], [34, 115, true], [66, 115, true]],
};

function FaceFigure({ rank, suit, u }: { rank: string; suit: Suit; u: string }) {
  const red = suit === 'hearts' || suit === 'diamonds';
  const robe = rank === 'K' ? (red ? '#8f1226' : '#1e3a6e') : rank === 'Q' ? (red ? '#b81c3a' : '#5b2a86') : '#14532d';
  const robe2 = rank === 'K' ? '#d4a017' : rank === 'Q' ? '#e879a8' : '#38b26a';
  return (
    <>
      <defs>
        <linearGradient id={`${u}r`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={robe2} /><stop offset="0.35" stopColor={robe} /><stop offset="1" stopColor="#101018" />
        </linearGradient>
        <radialGradient id={`${u}f`} cx="0.42" cy="0.35" r="0.9">
          <stop offset="0" stopColor="#ffe3c2" /><stop offset="1" stopColor="#d99a68" />
        </radialGradient>
      </defs>
      <rect x="17" y="13" width="66" height="114" rx="6" fill="#f7ead0" stroke="#c9a44a" strokeWidth="1.6" />
      <rect x="20.5" y="16.5" width="59" height="107" rx="4" fill="none" stroke={robe} strokeWidth="1" opacity="0.65" />
      {Array.from({ length: 5 }, (_, i) => (
        <g key={i} transform={`translate(${26 + i * 12} 21) scale(0.32)`}><SuitGlyph suit={suit} fill={suitColor(suit)} /></g>
      ))}
      {/* robe / shoulders */}
      <path d="M28 124 C28 96 36 84 50 84 C64 84 72 96 72 124 Z" fill={`url(#${u}r)`} />
      <path d="M50 84 L42 124 L58 124 Z" fill="#f7ead0" opacity="0.9" />
      <path d="M50 88 L45 104 L50 118 L55 104 Z" fill={robe2} opacity="0.85" />
      {/* ermine collar */}
      <path d="M34 90 C40 82 60 82 66 90 C60 97 40 97 34 90 Z" fill="#fdf6e3" stroke="#c9b98a" strokeWidth="1" />
      {[[42, 90], [50, 92], [58, 90]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.5" fill="#333" />)}
      {/* head */}
      <ellipse cx="50" cy="62" rx="13" ry="15" fill={`url(#${u}f)`} />
      {rank === 'K' && <path d="M38 66 C38 82 44 90 50 90 C56 90 62 82 62 66 C58 74 54 76 50 76 C46 76 42 74 38 66 Z" fill="#e8e2d4" />}
      {rank === 'Q' && (
        <>
          <path d="M36 58 C34 76 38 86 42 90 L44 64 Z M64 58 C66 76 62 86 58 90 L56 64 Z" fill="#6b3a12" />
          <circle cx="50" cy="80" r="3" fill="#e8262f" stroke="#c9a44a" strokeWidth="1.2" />
        </>
      )}
      {rank === 'J' && <path d="M37 56 C40 46 60 46 63 56 C56 51 44 51 37 56 Z" fill="#4a2c0a" />}
      <circle cx="45.5" cy="61" r="1.5" fill="#26221c" /><circle cx="54.5" cy="61" r="1.5" fill="#26221c" />
      <path d="M46 70 C48.5 72 51.5 72 54 70" stroke="#9a5b3a" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      {/* crown / cap */}
      {rank === 'J' ? (
        <>
          <path d="M35 50 C38 38 48 34 54 40 C60 34 68 40 66 50 C58 45 43 45 35 50 Z" fill="#14532d" stroke="#c9a44a" strokeWidth="1.6" />
          <circle cx="66" cy="44" r="3.4" fill="#f5b921" stroke="#8a5a05" strokeWidth="1" />
        </>
      ) : (
        <>
          <path d="M36 50 L34 34 L44 44 L50 30 L56 44 L66 34 L64 50 Z" fill="#f5b921" stroke="#8a5a05" strokeWidth="1.8" strokeLinejoin="round" />
          <rect x="35" y="48" width="30" height="5" rx="2" fill="#d99a06" stroke="#8a5a05" strokeWidth="1.2" />
          <circle cx="50" cy="40" r="2.8" fill="#e8262f" /><circle cx="41" cy="44" r="2" fill="#2563eb" /><circle cx="59" cy="44" r="2" fill="#16a34a" />
        </>
      )}
      {/* sceptre / flower */}
      {rank === 'K' && (
        <g><rect x="68" y="62" width="3.4" height="46" rx="1.7" fill="#c98a04" transform="rotate(8 70 85)" />
          <circle cx="74" cy="56" r="5.5" fill="#ffd95e" stroke="#8a5a05" strokeWidth="1.4" /></g>
      )}
      {rank === 'Q' && (
        <g transform="translate(72 62) scale(0.62)"><SuitGlyph suit={suit} fill={suitColor(suit)} /></g>
      )}
      <g transform="translate(50 112) scale(0.55)"><SuitGlyph suit={suit} fill="#fff" /></g>
    </>
  );
}

export function PlayingCard({
  rank = 'A', suit = 'spades', faceDown = false, width = 72, highlighted = false, dimmed = false,
}: {
  rank?: string; suit?: string; faceDown?: boolean; width?: number;
  highlighted?: boolean; dimmed?: boolean;
}) {
  const u = useUid();
  const s = SUIT_MAP[suit] ?? 'spades';
  const color = suitColor(s);
  const height = width * 1.4;
  return (
    <svg width={width} height={height} viewBox="0 0 100 140" role="img"
      aria-label={faceDown ? 'card back' : `${rank} of ${s}`}
      style={{ opacity: dimmed ? 0.45 : 1, display: 'block' }} shapeRendering="geometricPrecision">
      <defs>
        <linearGradient id={`${u}bg`} x1="0" y1="0" x2="0.7" y2="1">
          <stop offset="0" stopColor="#ffffff" /><stop offset="0.55" stopColor="#f4f1e8" /><stop offset="1" stopColor="#ddd6c4" />
        </linearGradient>
        <linearGradient id={`${u}back`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7f1d2d" /><stop offset="0.5" stopColor="#5c0f1e" /><stop offset="1" stopColor="#3d0812" />
        </linearGradient>
        <pattern id={`${u}pat`} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="10" height="10" fill="none" />
          <path d="M5 0 L10 5 L5 10 L0 5 Z" fill="none" stroke="#d4a017" strokeWidth="0.9" opacity="0.75" />
          <circle cx="5" cy="5" r="1.1" fill="#d4a017" opacity="0.8" />
        </pattern>
      </defs>
      <ellipse cx="50" cy="137.5" rx="42" ry="2.6" fill="#000" opacity="0.38" />
      {highlighted && <rect x="0.8" y="0.8" width="98.4" height="138.4" rx="10" fill="none" stroke="#f5b921" strokeWidth="1.6" opacity="0.55" />}
      <g>
        <rect x="2" y="2" width="96" height="136" rx="9" fill={`url(#${u}bg)`}
          stroke={highlighted ? '#f5b921' : '#b8b0a0'} strokeWidth={highlighted ? 2.6 : 1.4} />
        {faceDown ? (
          <>
            <rect x="8" y="8" width="84" height="124" rx="6" fill={`url(#${u}back)`} />
            <rect x="8" y="8" width="84" height="124" rx="6" fill={`url(#${u}pat)`} />
            <rect x="8" y="8" width="84" height="124" rx="6" fill="none" stroke="#d4a017" strokeWidth="1.6" />
            <circle cx="50" cy="70" r="21" fill="#2a060d" stroke="#d4a017" strokeWidth="2" />
            <circle cx="50" cy="70" r="16.5" fill="none" stroke="#d4a017" strokeWidth="1" strokeDasharray="3 3" />
            <g transform="translate(50 70) scale(1.05)"><SuitGlyph suit="spades" fill="#f5b921" /></g>
            <path d="M8 14 L92 14 L92 26 C64 18 36 18 8 26 Z" fill="#fff" opacity="0.05" />
          </>
        ) : (
          <>
            {/* corner indices */}
            <g fill={color}>
              <text x="11" y="22" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="800"
                fontSize={rank === '10' ? 15 : 18}>{rank}</text>
              <g transform="translate(11 33) scale(0.62)"><SuitGlyph suit={s} fill={color} /></g>
              <g transform="rotate(180 50 70)">
                <text x="11" y="22" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="800"
                  fontSize={rank === '10' ? 15 : 18}>{rank}</text>
                <g transform="translate(11 33) scale(0.62)"><SuitGlyph suit={s} fill={color} /></g>
              </g>
            </g>
            {rank === 'A' ? (
              <>
                <circle cx="50" cy="70" r="27" fill="none" stroke="#c9a44a" strokeWidth="1.4" strokeDasharray="4 3" opacity="0.8" />
                <g transform="translate(50 70) scale(2.5)"><SuitGlyph suit={s} fill={color} /></g>
                <ellipse cx="41" cy="52" rx="8" ry="4" fill="#fff" opacity="0.35" transform="rotate(-24 41 52)" />
              </>
            ) : PIPS[rank] ? (
              PIPS[rank].map(([x, y, flip], i) => (
                <g key={i} transform={`translate(${x} ${y}) ${flip ? 'rotate(180)' : ''} scale(1.05)`}>
                  <SuitGlyph suit={s} fill={color} />
                </g>
              ))
            ) : (
              <FaceFigure rank={rank} suit={s} u={u} />
            )}
            <path d="M2 10 L98 10 L98 22 C66 14 34 14 2 22 Z" fill="#fff" opacity="0.10" />
          </>
        )}
      </g>
    </svg>
  );
}

/* ============================== CHIP / COIN / GEM / BOMB ============================== */

const CHIP_COLORS: Record<number, [string, string]> = {
  10: ['#9aa3ad', '#565e68'], 25: ['#22c55e', '#14532d'], 50: ['#3b82f6', '#1e3a8a'],
  100: ['#3a3f4a', '#101216'], 250: ['#a855f7', '#581c87'], 500: ['#be123c', '#5c0f1e'],
  1000: ['#f5b921', '#92600a'],
};

export function Chip({ value, size = 56, color }: { value: number; size?: number; color?: string }) {
  const u = useUid();
  const [light, dark] = color ? [color, color] : (CHIP_COLORS[value] ?? ['#0d9488', '#064e4a']);
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={`chip ${value}`}>
      <defs>
        <radialGradient id={`${u}c`} cx="0.38" cy="0.32" r="0.95">
          <stop offset="0" stopColor={light} /><stop offset="0.65" stopColor={dark} /><stop offset="1" stopColor={dark} />
        </radialGradient>
        <radialGradient id={`${u}i`} cx="0.4" cy="0.34" r="0.95">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.34" /><stop offset="0.6" stopColor="#ffffff" stopOpacity="0.05" />
          <stop offset="1" stopColor="#000000" stopOpacity="0.32" />
        </radialGradient>
      </defs>
      <ellipse cx="50" cy="93" rx="38" ry="5.5" fill="#000" opacity="0.42" />
      <circle cx="50" cy="50" r="46" fill={`url(#${u}c)`} stroke="#00000066" strokeWidth="1.5" />
      {Array.from({ length: 8 }, (_, i) => (
        <rect key={i} x="43.5" y="4.5" width="13" height="15" rx="2.5" fill="#f8f5ec"
          stroke="#00000033" transform={`rotate(${i * 45} 50 50)`} />
      ))}
      <circle cx="50" cy="50" r="33" fill={dark} stroke="#ffffff55" strokeWidth="1.4" />
      <circle cx="50" cy="50" r="33" fill={`url(#${u}i)`} />
      <circle cx="50" cy="50" r="28.5" fill="none" stroke="#ffffff88" strokeWidth="1.3" strokeDasharray="3.5 3.5" />
      <text x="50" y="58" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="900"
        fontSize={value >= 1000 ? 19 : 23} fill="#fff" stroke="#00000055" strokeWidth="0.6">{value}</text>
      <ellipse cx="36" cy="26" rx="17" ry="7" fill="#fff" opacity="0.28" transform="rotate(-24 36 26)" />
    </svg>
  );
}

export function DiamondGem({ size = 48, color = '#4fd8f2' }: { size?: number; color?: string }) {
  const u = useUid();
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="diamond">
      <defs>
        <linearGradient id={`${u}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" /><stop offset="0.35" stopColor={color} /><stop offset="1" stopColor={color} />
        </linearGradient>
      </defs>
      <ellipse cx="50" cy="91" rx="24" ry="4.5" fill="#000" opacity="0.35" />
      <polygon points="24,28 76,28 90,47 50,90 10,47" fill={`url(#${u}g)`} stroke="#00000055" strokeWidth="2" strokeLinejoin="round" />
      <polygon points="24,28 41,28 33,47 10,47" fill="#fff" opacity="0.45" />
      <polygon points="41,28 59,28 63,47 37,47" fill="#fff" opacity="0.22" />
      <polygon points="59,28 76,28 90,47 63,47" fill="#000" opacity="0.16" />
      <polygon points="10,47 37,47 50,90" fill="#fff" opacity="0.14" />
      <polygon points="63,47 90,47 50,90" fill="#000" opacity="0.2" />
      <polyline points="10,47 90,47" stroke="#ffffffaa" strokeWidth="1.4" fill="none" />
      <polyline points="24,28 37,47 50,90 63,47 76,28" stroke="#ffffff77" strokeWidth="1.2" fill="none" />
      <path d="M28 14 l2 5 5.2.7 -3.8 3.6 1 5.1 -4.4-2.5 -4.4 2.5 1-5.1 -3.8-3.6 5.2-.7Z" fill="#fff" />
    </svg>
  );
}

export function MineBomb({ size = 48 }: { size?: number }) {
  const u = useUid();
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="mine">
      <defs>
        <radialGradient id={`${u}b`} cx="0.36" cy="0.3" r="0.95">
          <stop offset="0" stopColor="#8b93a5" /><stop offset="0.4" stopColor="#343947" /><stop offset="1" stopColor="#0b0d13" />
        </radialGradient>
      </defs>
      <ellipse cx="50" cy="93" rx="28" ry="5" fill="#000" opacity="0.45" />
      {Array.from({ length: 8 }, (_, i) => {
        const [x1, y1] = polar(50, 56, 30, i * 45);
        const [x2, y2] = polar(50, 56, 42, i * 45);
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#232733" strokeWidth="7" strokeLinecap="round" />;
      })}
      <circle cx="50" cy="56" r="32" fill={`url(#${u}b)`} stroke="#05070b" strokeWidth="2" />
      <rect x="42" y="16" width="16" height="12" rx="3" fill="#4a5163" stroke="#14171f" strokeWidth="1.6" />
      <path d="M50 16 C50 8 58 6 64 9" stroke="#c98a04" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M66 2 l2 5 5.4.6 -4 3.7 1.1 5.3 -4.5-2.7 -4.5 2.7 1.1-5.3 -4-3.7 5.4-.6Z" fill="#ffb020" stroke="#c2610a" strokeWidth="1" />
      <ellipse cx="38" cy="42" rx="10" ry="6" fill="#fff" opacity="0.4" transform="rotate(-28 38 42)" />
      <circle cx="50" cy="56" r="10" fill="none" stroke="#e8262f" strokeWidth="2.4" opacity="0.9" />
      <circle cx="50" cy="56" r="3.4" fill="#e8262f" />
    </svg>
  );
}

export function GoldCoin({ side = 'heads', size = 72 }: { side?: 'heads' | 'tails'; size?: number }) {
  const u = useUid();
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={`coin ${side}`}>
      <defs>
        <radialGradient id={`${u}c`} cx="0.38" cy="0.3" r="0.98">
          <stop offset="0" stopColor="#fff3b0" /><stop offset="0.45" stopColor="#f5b921" />
          <stop offset="0.82" stopColor="#c98a04" /><stop offset="1" stopColor="#8a5a05" />
        </radialGradient>
        <path id={`${u}arc`} d="M50 14 a36 36 0 1 1 -0.01 0" fill="none" />
      </defs>
      <circle cx="50" cy="50" r="46" fill={`url(#${u}c)`} stroke="#6e4503" strokeWidth="2.4" />
      {Array.from({ length: 36 }, (_, i) => {
        const [x1, y1] = polar(50, 50, 43, i * 10);
        const [x2, y2] = polar(50, 50, 46, i * 10);
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#8a5a05" strokeWidth="1.6" opacity="0.7" />;
      })}
      <circle cx="50" cy="50" r="39" fill="none" stroke="#8a5a05" strokeWidth="1.6" opacity="0.75" />
      <circle cx="50" cy="50" r="30" fill="#00000014" stroke="#fff3b0" strokeWidth="1.2" opacity="0.9" />
      {side === 'heads' ? (
        <>
          <text fontFamily="Georgia,serif" fontWeight="800" fontSize="9.5" letterSpacing="3.2" fill="#7c4d04">
            <textPath href={`#${u}arc`} startOffset="2%">LUCKY CHIPS · ОРЕЛ ·</textPath>
          </text>
          {/* вымышленный орёл с распростёртыми крыльями, гравировка в два тона */}
          <g fill="#8a5a05" transform="translate(0.7 0.9)">
            <path d="M50 34 C46 30 40 30 38 34 C34 28 26 24 18 25 C24 30 27 34 28 39 C23 37 18 37 15 39 C21 43 26 47 29 52 L38 46 C38 56 42 66 46 72 L43 80 L48 76 L50 81 L52 76 L57 80 L54 72 C58 66 62 56 62 46 L71 52 C74 47 79 43 85 39 C82 37 77 37 72 39 C73 34 76 30 82 25 C74 24 66 28 62 34 C60 30 54 30 50 34 Z" />
          </g>
          <g fill="#ffe9a3">
            <path d="M50 34 C46 30 40 30 38 34 C34 28 26 24 18 25 C24 30 27 34 28 39 C23 37 18 37 15 39 C21 43 26 47 29 52 L38 46 C38 56 42 66 46 72 L43 80 L48 76 L50 81 L52 76 L57 80 L54 72 C58 66 62 56 62 46 L71 52 C74 47 79 43 85 39 C82 37 77 37 72 39 C73 34 76 30 82 25 C74 24 66 28 62 34 C60 30 54 30 50 34 Z" />
          </g>
          <circle cx="50" cy="33" r="5.2" fill="#ffe9a3" stroke="#8a5a05" strokeWidth="1.4" />
          <path d="M54.5 32 L60 34.5 L54.8 37 Z" fill="#c98a04" stroke="#8a5a05" strokeWidth="1" />
          <circle cx="51.5" cy="32" r="1.15" fill="#5c3a02" />
          <path d="M44 50 C47 55 53 55 56 50 M44 58 C47 63 53 63 56 58" stroke="#b97e06" strokeWidth="1.6" fill="none" strokeLinecap="round" />
          <circle cx="50" cy="47" r="4.6" fill="#f5b921" stroke="#8a5a05" strokeWidth="1.3" />
          <text x="50" y="50.6" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="900" fontSize="7" fill="#7c4d04">L</text>
        </>
      ) : (
        <>
          <text fontFamily="Georgia,serif" fontWeight="800" fontSize="9.5" letterSpacing="3.4" fill="#7c4d04">
            <textPath href={`#${u}arc`} startOffset="4%">FORTUNA · РЕШКА ·</textPath>
          </text>
          {/* номинал и лавровый узор */}
          <text x="50.8" y="63.8" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="900" fontSize="34" fill="#8a5a05">1</text>
          <text x="50" y="63" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="900" fontSize="34" fill="#ffe9a3">1</text>
          <text x="50" y="76" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="800" fontSize="8.5" letterSpacing="2.4" fill="#7c4d04">ФИШКА</text>
          {[0, 1].map(sideSign => (
            <g key={sideSign} transform={`translate(50 58) scale(${sideSign ? -1 : 1} 1)`} fill="#c98a04">
              {[0, 1, 2, 3, 4].map(i => (
                <ellipse key={i} cx={-24 + i * 1.5} cy={16 - i * 8.5} rx="3.4" ry="6"
                  transform={`rotate(${-38 + i * 13} ${-24 + i * 1.5} ${16 - i * 8.5})`} opacity="0.9" />
              ))}
            </g>
          ))}
          <path d="M34 24 l1.6 3.6 3.9.5 -2.9 2.7.8 3.8 -3.4-2 -3.4 2 .8-3.8 -2.9-2.7 3.9-.5Z M66 24 l1.6 3.6 3.9.5 -2.9 2.7.8 3.8 -3.4-2 -3.4 2 .8-3.8 -2.9-2.7 3.9-.5Z" fill="#ffe9a3" stroke="#8a5a05" strokeWidth="0.8" />
        </>
      )}
      <ellipse cx="35" cy="27" rx="17" ry="7" fill="#fff" opacity="0.35" transform="rotate(-26 35 27)" />
    </svg>
  );
}

/* ============================== JET PLANE ============================== */

export function JetPlane({ width = 220 }: { width?: number }) {
  const u = useUid();
  const windows = Array.from({ length: 11 }, (_, i) => 128 + i * 13.5);
  return (
    <svg width={width} height={width * 0.4375} viewBox="0 0 320 140" role="img" aria-label="jet plane">
      <defs>
        <linearGradient id={`${u}body`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" /><stop offset="0.32" stopColor="#dfe7f2" />
          <stop offset="0.58" stopColor="#9fb2c8" /><stop offset="0.8" stopColor="#5d718c" /><stop offset="1" stopColor="#33415a" />
        </linearGradient>
        <linearGradient id={`${u}wing`} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0" stopColor="#c7d4e6" /><stop offset="0.55" stopColor="#7e93b0" /><stop offset="1" stopColor="#3d4f6b" />
        </linearGradient>
        <linearGradient id={`${u}tail`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0f766e" /><stop offset="0.55" stopColor="#064e4a" /><stop offset="1" stopColor="#022c2a" />
        </linearGradient>
        <linearGradient id={`${u}gold`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#f5b921" /><stop offset="1" stopColor="#b97e08" />
        </linearGradient>
        <radialGradient id={`${u}eng`} cx="0.4" cy="0.4" r="0.9">
          <stop offset="0" stopColor="#e8eef7" /><stop offset="0.6" stopColor="#7e93b0" /><stop offset="1" stopColor="#2c3a50" />
        </radialGradient>
      </defs>

      {/* far wing + far engine */}
      <path d="M150 74 L104 34 L122 32 L176 68 Z" fill="#5d718c" opacity="0.85" />
      <g opacity="0.9">
        <rect x="116" y="44" width="34" height="13" rx="6.5" fill="#4a5d78" />
        <ellipse cx="149" cy="50.5" rx="4" ry="6" fill="#141c2a" />
      </g>

      {/* tail fin */}
      <path d="M52 66 C40 44 34 24 36 8 L58 8 C66 26 74 44 86 58 L70 68 Z" fill={`url(#${u}tail)`} stroke="#022c2a" strokeWidth="1.6" />
      <path d="M44 60 C38 44 36 28 38 14" stroke="#5eead4" strokeWidth="2.4" fill="none" opacity="0.55" />
      {/* chip logo on tail */}
      <g transform="translate(56 36)">
        <circle r="12.5" fill="#f5b921" stroke="#8a5a05" strokeWidth="1.6" />
        {Array.from({ length: 8 }, (_, i) => (
          <rect key={i} x="-2.4" y="-12.5" width="4.8" height="5" fill="#f8f5ec" transform={`rotate(${i * 45})`} />
        ))}
        <circle r="7" fill="#064e4a" />
        <text y="4" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="900" fontSize="10" fill="#ffe9a3">7</text>
      </g>
      {/* horizontal stabiliser */}
      <path d="M58 76 L22 96 L34 100 L76 84 Z" fill={`url(#${u}wing)`} stroke="#33415a" strokeWidth="1.2" />

      {/* fuselage */}
      <path d="M30 78 C30 64 52 54 96 50 L238 46 C282 45 308 56 312 68 C314 76 306 84 286 88 L110 96 C62 98 30 92 30 78 Z"
        fill={`url(#${u}body)`} stroke="#2c3a50" strokeWidth="1.8" />
      {/* cheatline */}
      <path d="M34 84 C90 90 220 86 300 74 L302 80 C220 94 92 97 38 90 Z" fill={`url(#${u}gold)`} opacity="0.95" />
      <path d="M34 82 C96 88 222 84 302 71 L303 74 C222 87 96 91 35 85 Z" fill="#0f766e" />
      {/* belly shading + top highlight */}
      <path d="M60 94 C140 97 250 92 296 82 C260 93 130 100 72 97 Z" fill="#1c2940" opacity="0.35" />
      <path d="M70 56 C140 50 240 48 292 58 C230 52 130 53 78 60 Z" fill="#fff" opacity="0.75" />

      {/* cockpit */}
      <path d="M272 54 C288 56 300 61 305 67 L282 68 C276 64 272 59 272 54 Z" fill="#12233d" />
      <path d="M276 56 C286 58 294 61 299 65 L284 66 C280 63 277 60 276 56 Z" fill="#7dd3fc" opacity="0.75" />
      {/* doors + windows */}
      <rect x="104" y="56" width="11" height="24" rx="5" fill="none" stroke="#7e93b0" strokeWidth="1.4" />
      <rect x="258" y="54" width="11" height="24" rx="5" fill="none" stroke="#7e93b0" strokeWidth="1.4" />
      {windows.map((x, i) => (
        <rect key={i} x={x} y="60" width="8" height="6.4" rx="3" fill="#16324f" stroke="#b9cadd" strokeWidth="0.8" />
      ))}
      <text x="150" y="80" fontFamily="Georgia,serif" fontWeight="800" fontSize="12.5" letterSpacing="2.5" fill="#33415a">
        LUCKY AIR
      </text>

      {/* near wing */}
      <path d="M168 84 L112 128 L140 130 L208 90 Z" fill={`url(#${u}wing)`} stroke="#2c3a50" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M168 86 L124 122" stroke="#e8eef7" strokeWidth="2.4" opacity="0.6" />
      <path d="M112 128 L104 116 L118 118 L126 129 Z" fill="#0f766e" stroke="#064e4a" strokeWidth="1.2" />
      {/* near engine */}
      <g>
        <path d="M150 96 L146 106 L160 106 L162 94 Z" fill="#5d718c" />
        <rect x="128" y="104" width="52" height="21" rx="10.5" fill={`url(#${u}eng)`} stroke="#2c3a50" strokeWidth="1.6" />
        <ellipse cx="179" cy="114.5" rx="5.5" ry="9.5" fill="#0d1626" />
        <ellipse cx="179" cy="114.5" rx="3" ry="6" fill="#2c4a6e" />
        <path d="M134 108 C146 105 164 105 174 108" stroke="#fff" strokeWidth="2.6" fill="none" opacity="0.7" strokeLinecap="round" />
        <rect x="140" y="117" width="30" height="4.6" rx="2.3" fill={`url(#${u}gold)`} opacity="0.9" />
      </g>
      {/* nav lights */}
      <circle cx="310" cy="70" r="2.6" fill="#fff" />
      <circle cx="108" cy="124" r="2.6" fill="#e8262f" />
      <circle cx="40" cy="12" r="2.2" fill="#22c55e" />
    </svg>
  );
}

/* ============================== ROULETTE WHEEL ============================== */

export const ROULETTE_ORDER = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5,
  24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26,
];
export const ROULETTE_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

function wedge(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number) {
  const [x0, y0] = polar(cx, cy, r1, a0);
  const [x1, y1] = polar(cx, cy, r1, a1);
  const [x2, y2] = polar(cx, cy, r0, a1);
  const [x3, y3] = polar(cx, cy, r0, a0);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r1} ${r1} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)} L${x2.toFixed(2)} ${y2.toFixed(2)} A${r0} ${r0} 0 0 0 ${x3.toFixed(2)} ${y3.toFixed(2)} Z`;
}

export function RouletteWheel({
  size = 320, rotation = 0, ballAngle, ballRadius01 = 0.8, highlightNumber,
}: {
  size?: number; rotation?: number; ballAngle?: number;
  ballRadius01?: number; highlightNumber?: number | null;
}) {
  const u = useUid();
  const C = 200;
  const step = 360 / 37;
  const [bx, by] = ballAngle === undefined ? [0, 0] : polar(C, C, ballRadius01 * C, ballAngle);
  return (
    <svg width={size} height={size} viewBox="0 0 400 400" role="img" aria-label="roulette wheel">
      <defs>
        <radialGradient id={`${u}wood`} cx="0.42" cy="0.38" r="0.85">
          <stop offset="0" stopColor="#8a4b21" /><stop offset="0.55" stopColor="#5d2d10" />
          <stop offset="0.85" stopColor="#3a1a07" /><stop offset="1" stopColor="#241003" />
        </radialGradient>
        <radialGradient id={`${u}bowl`} cx="0.45" cy="0.4" r="0.85">
          <stop offset="0" stopColor="#4a4f5e" /><stop offset="0.6" stopColor="#232733" /><stop offset="1" stopColor="#0d0f16" />
        </radialGradient>
        <linearGradient id={`${u}gold`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff3b0" /><stop offset="0.5" stopColor="#d99a06" /><stop offset="1" stopColor="#8a5a05" />
        </linearGradient>
        <radialGradient id={`${u}ball`} cx="0.35" cy="0.3" r="0.95">
          <stop offset="0" stopColor="#ffffff" /><stop offset="0.55" stopColor="#e8e4da" /><stop offset="1" stopColor="#9a958a" />
        </radialGradient>
        <filter id={`${u}sh`} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="6" stdDeviation="7" floodColor="#000" floodOpacity="0.55" />
        </filter>
      </defs>

      <g filter={`url(#${u}sh)`}>
        {/* wooden rim */}
        <circle cx={C} cy={C} r="197" fill={`url(#${u}wood)`} stroke="#180a02" strokeWidth="2.5" />
        {[188, 178, 168].map((r, i) => (
          <circle key={r} cx={C} cy={C} r={r} fill="none" stroke={i === 1 ? '#d4a017' : '#00000055'}
            strokeWidth={i === 1 ? 2 : 5} opacity={i === 1 ? 0.85 : 0.5} />
        ))}
        {Array.from({ length: 8 }, (_, i) => {
          const [x, y] = polar(C, C, 183, i * 45 + 22.5);
          return (
            <g key={i}>
              <polygon points="0,-7 5,0 0,7 -5,0" transform={`translate(${x} ${y}) rotate(${i * 45 + 22.5})`}
                fill={`url(#${u}gold)`} stroke="#6e4503" strokeWidth="1" />
            </g>
          );
        })}
        {/* ball track */}
        <circle cx={C} cy={C} r="164" fill={`url(#${u}bowl)`} />
        <circle cx={C} cy={C} r="164" fill="none" stroke="#000" strokeWidth="2" opacity="0.6" />
        <path d="M70 96 A150 150 0 0 1 210 52" stroke="#ffffff" strokeWidth="7" fill="none" opacity="0.10" strokeLinecap="round" />

        {/* rotating rotor */}
        <g transform={`rotate(${rotation} ${C} ${C})`}>
          <circle cx={C} cy={C} r="140" fill="#14161f" />
          {ROULETTE_ORDER.map((n, i) => {
            const a0 = i * step - step / 2;
            const a1 = i * step + step / 2;
            const fill = n === 0 ? '#0e7a3d' : ROULETTE_RED.has(n) ? '#b01224' : '#171a23';
            const [tx, ty] = polar(C, C, 126, i * step);
            return (
              <g key={n}>
                <path d={wedge(C, C, 96, 140, a0, a1)} fill={fill} stroke="#c9c2b2" strokeWidth="1.1" />
                <path d={wedge(C, C, 128, 140, a0, a1)} fill="#ffffff" opacity="0.10" />
                {highlightNumber === n && (
                  <path d={wedge(C, C, 94, 142, a0, a1)} fill="#f5b921" opacity="0.45"
                    stroke="#ffe9a3" strokeWidth="2.4" className="art-pulse" style={anim()} />
                )}
                <text x={tx} y={ty} textAnchor="middle" dominantBaseline="central"
                  fontFamily="Georgia,serif" fontWeight="800" fontSize="14.5" fill="#f8f5ec"
                  transform={`rotate(${i * step} ${tx} ${ty})`}>{n}</text>
              </g>
            );
          })}
          {/* pocket separators */}
          {ROULETTE_ORDER.map((n, i) => {
            const [x1, y1] = polar(C, C, 96, i * step - step / 2);
            const [x2, y2] = polar(C, C, 140, i * step - step / 2);
            return <line key={n} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#e8e2d2" strokeWidth="2.2" opacity="0.9" />;
          })}
          <circle cx={C} cy={C} r="96" fill="none" stroke={`url(#${u}gold)`} strokeWidth="3" />
          {/* inner cone + turret cross */}
          <circle cx={C} cy={C} r="92" fill={`url(#${u}bowl)`} />
          <circle cx={C} cy={C} r="92" fill="none" stroke="#000" strokeWidth="1.6" opacity="0.6" />
          {[0, 90, 180, 270].map(a => (
            <g key={a} transform={`rotate(${a} ${C} ${C})`}>
              <path d={`M${C - 9} ${C} L${C - 5} ${C - 78} Q${C} ${C - 86} ${C + 5} ${C - 78} L${C + 9} ${C} Z`}
                fill={`url(#${u}gold)`} stroke="#6e4503" strokeWidth="1.4" />
              <circle cx={C} cy={C - 80} r="6.5" fill={`url(#${u}gold)`} stroke="#6e4503" strokeWidth="1.4" />
            </g>
          ))}
          <circle cx={C} cy={C} r="25" fill={`url(#${u}gold)`} stroke="#6e4503" strokeWidth="2" />
          <circle cx={C} cy={C} r="17" fill="#3d0812" stroke="#ffe9a3" strokeWidth="1.4" />
          <g transform={`translate(${C} ${C}) scale(0.85)`}><SuitGlyph suit="spades" fill="#f5b921" /></g>
          <ellipse cx={C - 34} cy={C - 44} rx="42" ry="15" fill="#fff" opacity="0.10" transform={`rotate(-28 ${C - 34} ${C - 44})`} />
        </g>

        {/* ball (absolute angle, independent of rotor) */}
        {ballAngle !== undefined && (
          <g>
            <ellipse cx={bx + 3} cy={by + 5} rx="10" ry="6" fill="#000" opacity="0.45" />
            <circle cx={bx} cy={by} r="10.5" fill={`url(#${u}ball)`} stroke="#6e6a60" strokeWidth="1" />
            <circle cx={bx - 3.5} cy={by - 4} r="3" fill="#fff" />
          </g>
        )}
      </g>
    </svg>
  );
}

/* ============================== GAME CARD ART ============================== */

export type GameArtName =
  | 'blackjack' | 'roulette' | 'slots' | 'slots2' | 'mines'
  | 'dice' | 'coin' | 'plinko' | 'poker' | 'hilo' | 'keno' | 'scratch';

function Stars({ n = 26, seed = 7 }: { n?: number; seed?: number }) {
  const pts = Array.from({ length: n }, (_, i) => {
    const x = ((i * 67 + seed * 31) % 390) + 5;
    const y = ((i * 41 + seed * 17) % 150) + 6;
    return { x, y, r: (i % 3) * 0.7 + 0.9, o: 0.35 + (i % 5) * 0.13 };
  });
  return (
    <g className="art-twinkle" style={anim()}>
      {pts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={p.r} fill="#fff" opacity={p.o} />)}
    </g>
  );
}

function ChipStack({ x, y, values }: { x: number; y: number; values: number[] }) {
  return (
    <g>
      {values.map((v, i) => (
        <g key={i} transform={`translate(${x + (i % 2) * 3} ${y - i * 9})`}>
          <Chip value={v} size={44} />
        </g>
      ))}
    </g>
  );
}

function SlotMachineArt({ u, moon }: { u: string; moon: boolean }) {
  const syms: SlotSymbolName[] = moon ? ['moon', 'star', 'gem_purple'] : ['seven_gold', 'cherry', 'bell'];
  return (
    <>
      <defs>
        <linearGradient id={`${u}cab`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={moon ? '#3b2a63' : '#8a5a05'} />
          <stop offset="0.5" stopColor={moon ? '#241845' : '#5c0f1e'} />
          <stop offset="1" stopColor={moon ? '#150d30' : '#2a060d'} />
        </linearGradient>
        <linearGradient id={`${u}reel`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#cfc9ba" /><stop offset="0.22" stopColor="#fdfaf2" />
          <stop offset="0.78" stopColor="#fdfaf2" /><stop offset="1" stopColor="#b8b0a0" />
        </linearGradient>
      </defs>
      {moon && <Stars n={30} seed={11} />}
      <g className="art-float" style={anim()}>
        <rect x="96" y="26" width="208" height="196" rx="22" fill={`url(#${u}cab)`}
          stroke={moon ? '#a78bfa' : '#f5b921'} strokeWidth="3" />
        <rect x="108" y="38" width="184" height="34" rx="12" fill="#12060a" stroke={moon ? '#a78bfa' : '#f5b921'} strokeWidth="1.6" />
        <text x="200" y="62" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="900" fontSize="21"
          letterSpacing="3" fill={moon ? '#ddd6fe' : '#ffd95e'}>{moon ? 'MOONLIGHT' : 'GOLD SEVEN'}</text>
        {Array.from({ length: 9 }, (_, i) => (
          <circle key={i} cx={118 + i * 20.5} cy="33" r="3.6" fill={i % 2 ? '#ffd95e' : '#ff5d5d'}
            className="art-pulse" style={{ ...anim(), animationDelay: `${i * 0.16}s` }} />
        ))}
        {syms.map((s, i) => (
          <g key={s}>
            <rect x={116 + i * 60} y="84" width="52" height="76" rx="9" fill={`url(#${u}reel)`} stroke="#8a8272" strokeWidth="1.6" />
            <g transform={`translate(${118 + i * 60} 96)`} className={i === 1 ? 'art-sway' : undefined} style={anim()}>
              <SlotSymbol symbol={s} size={48} />
            </g>
            <path d={`M${116 + i * 60} 88 L${168 + i * 60} 88 L${160 + i * 60} 104 L${124 + i * 60} 104 Z`} fill="#fff" opacity="0.35" />
          </g>
        ))}
        <rect x="128" y="174" width="144" height="30" rx="9" fill="#12060a" stroke={moon ? '#a78bfa' : '#f5b921'} strokeWidth="1.6" />
        <text x="200" y="195" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="800" fontSize="15"
          letterSpacing="2" fill={moon ? '#c4b5fd' : '#ffd95e'}>{moon ? '· JACKPOT ·' : '· JACKPOT ·'}</text>
        <line x1="312" y1="86" x2="330" y2="52" stroke="#c9c2b2" strokeWidth="6" strokeLinecap="round" />
        <circle cx="332" cy="48" r="11" fill="#e8262f" stroke="#7d0a18" strokeWidth="2" />
        <ellipse cx="328" cy="44" rx="4" ry="2.6" fill="#fff" opacity="0.7" />
      </g>
      <ChipStack x={38} y={196} values={[100, 500, 1000]} />
      <g transform="translate(322 188)"><Chip value={250} size={46} /></g>
    </>
  );
}

function Die({ x, y, size, faces, rot }: { x: number; y: number; size: number; faces: [number, number, number]; rot: number }) {
  const pip = (cx: number, cy: number, n: number, skew: string) => {
    const pos: Record<number, [number, number][]> = {
      1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]],
      4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
      5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
      6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
    };
    return (
      <g transform={`translate(${cx} ${cy}) ${skew}`}>
        {pos[n].map(([px, py], i) => (
          <circle key={i} cx={px * size * 0.17} cy={py * size * 0.17} r={size * 0.075} fill="#1b1e2a" />
        ))}
      </g>
    );
  };
  const s = size;
  return (
    <g transform={`translate(${x} ${y}) rotate(${rot})`}>
      <ellipse cx="0" cy={s * 0.72} rx={s * 0.62} ry={s * 0.14} fill="#000" opacity="0.4" />
      <polygon points={`0,${-s * 0.62} ${s * 0.54},${-s * 0.31} 0,0 ${-s * 0.54},${-s * 0.31}`} fill="#ffffff" stroke="#b8b0a0" strokeWidth="1.6" />
      <polygon points={`${-s * 0.54},${-s * 0.31} 0,0 0,${s * 0.62} ${-s * 0.54},${s * 0.31}`} fill="#ddd6c4" stroke="#b8b0a0" strokeWidth="1.6" />
      <polygon points={`0,0 ${s * 0.54},${-s * 0.31} ${s * 0.54},${s * 0.31} 0,${s * 0.62}`} fill="#c4bca6" stroke="#b8b0a0" strokeWidth="1.6" />
      {pip(0, -s * 0.31, faces[0], 'scale(1 0.58)')}
      {pip(-s * 0.27, s * 0.16, faces[1], 'skewY(30) scale(0.86 1)')}
      {pip(s * 0.27, s * 0.16, faces[2], 'skewY(-30) scale(0.86 1)')}
    </g>
  );
}

export function GameCardArt({ game }: { game: GameArtName | string }) {
  const u = useUid();
  const bg: Record<string, [string, string, string]> = {
    blackjack: ['#0d5c3a', '#073d26', '#03231a'],
    roulette: ['#5c0f1e', '#3d0812', '#1c040a'],
    slots: ['#4a2c05', '#2a1a04', '#140b02'],
    slots2: ['#2a1a52', '#1a0f38', '#0b0620'],
    mines: ['#123a4a', '#0a2432', '#05141d'],
    hilo: ['#0d4a5c', '#083242', '#041c26'],
    keno: ['#4a0d3a', '#320826', '#1a0414'],
    scratch: ['#5c3a05', '#3d2604', '#1c1102'],
    dice: ['#3d2a63', '#261845', '#120a28'],
    coin: ['#5c4305', '#3a2a04', '#1c1302'],
    plinko: ['#0d4a42', '#07302b', '#031a17'],
    poker: ['#5c1220', '#3d0a14', '#1c040a'],
  };
  const [b1, b2, b3] = bg[game] ?? bg.blackjack;
  return (
    <svg viewBox="0 0 400 240" width="100%" height="100%" preserveAspectRatio="xMidYMid slice"
      role="img" aria-label={`${game} art`} style={{ display: 'block' }}>
      <defs>
        <radialGradient id={`${u}bg`} cx="0.5" cy="0.32" r="1.05">
          <stop offset="0" stopColor={b1} /><stop offset="0.55" stopColor={b2} /><stop offset="1" stopColor={b3} />
        </radialGradient>
        <radialGradient id={`${u}glow`} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffe9a3" stopOpacity="0.34" /><stop offset="1" stopColor="#ffe9a3" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="400" height="240" fill={`url(#${u}bg)`} />
      <ellipse cx="200" cy="96" rx="210" ry="120" fill={`url(#${u}glow)`} />
      <ellipse cx="200" cy="252" rx="260" ry="66" fill="#000" opacity="0.32" />

      {game === 'blackjack' && (
        <>
          <ellipse cx="200" cy="238" rx="250" ry="72" fill="#0a4a2e" stroke="#c9a44a" strokeWidth="2" opacity="0.9" />
          <g className="art-float" style={anim()}>
            <g transform="translate(118 34) rotate(-11 36 50)"><PlayingCard rank="A" suit="spades" width={76} /></g>
            <g transform="translate(196 26) rotate(9 36 50)"><PlayingCard rank="K" suit="hearts" width={76} highlighted /></g>
          </g>
          <ChipStack x={52} y={198} values={[100, 100, 500]} />
          <g transform="translate(310 196)"><Chip value={1000} size={46} /></g>
          <g transform="translate(286 168)"><Chip value={25} size={40} /></g>
        </>
      )}

      {game === 'roulette' && (
        <>
          <g transform="translate(196 -34)" className="art-spin-slow" style={anim()}>
            <RouletteWheel size={300} rotation={24} ballAngle={118} ballRadius01={0.76} highlightNumber={7} />
          </g>
          <ChipStack x={36} y={196} values={[50, 250, 1000]} />
          <g transform="translate(96 204)"><Chip value={100} size={42} /></g>
        </>
      )}

      {game === 'slots' && <SlotMachineArt u={u} moon={false} />}
      {game === 'slots2' && <SlotMachineArt u={u} moon />}

      {game === 'mines' && (
        <>
          {Array.from({ length: 5 }, (_, r) =>
            Array.from({ length: 5 }, (_, c) => {
              const x = 104 + c * 42; const y = 22 + r * 42;
              const open = (r * 5 + c) % 4 === 1;
              return (
                <g key={`${r}-${c}`}>
                  <rect x={x} y={y} width="37" height="37" rx="8"
                    fill={open ? '#0a2e3d' : '#1d5a73'} stroke="#7dd3fc" strokeWidth="1.2" opacity={open ? 1 : 0.92} />
                  <rect x={x + 3} y={y + 3} width="31" height="12" rx="6" fill="#fff" opacity={open ? 0.04 : 0.16} />
                </g>
              );
            }))}
          <g transform="translate(150 58)" className="art-float" style={anim()}><DiamondGem size={40} /></g>
          <g transform="translate(234 142)"><DiamondGem size={40} color="#7ee787" /></g>
          <g transform="translate(192 100)" className="art-pulse" style={anim()}><MineBomb size={44} /></g>
          <ChipStack x={34} y={198} values={[100, 500]} />
        </>
      )}

      {game === 'hilo' && (
        <>
          <ellipse cx="200" cy="238" rx="250" ry="72" fill="#0a3d4a" stroke="#c9a44a" strokeWidth="2" opacity="0.9" />
          <g className="art-float" style={anim()}>
            <g transform="translate(128 40) rotate(-8 36 50)"><PlayingCard rank="7" suit="diamonds" width={76} /></g>
            <g transform="translate(206 30) rotate(8 36 50)"><PlayingCard rank="?" suit="?" width={76} faceDown /></g>
          </g>
          <path d="M96 66 L120 40 L144 66" fill="none" stroke="#2ee6a8" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M262 92 L286 118 L310 92" fill="none" stroke="#ff7a7a" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
          <ChipStack x={48} y={198} values={[100, 500]} />
          <g transform="translate(318 196)"><Chip value={1000} size={46} /></g>
        </>
      )}

      {game === 'keno' && (
        <>
          <circle cx="200" cy="104" r="86" fill="rgba(255,255,255,.06)" stroke="#e879f9" strokeWidth="3" />
          <circle cx="200" cy="104" r="86" fill="none" stroke="#fff" strokeWidth="1" opacity="0.25" />
          {[[150,140,'#e11d48',7],[196,152,'#2563eb',23],[242,138,'#059669',41],[172,108,'#d97706',58],[226,104,'#7c3aed',66],[200,70,'#0891b2',80],[156,82,'#db2777',12],[248,84,'#65a30d',34]].map(([x,y,c,n],i) => (
            <g key={i} className={i % 2 ? 'art-float' : 'art-sway'} style={anim()}>
              <circle cx={x as number} cy={y as number} r="21" fill={c as string} />
              <circle cx={(x as number) - 7} cy={(y as number) - 8} r="6" fill="#fff" opacity="0.5" />
              <text x={x as number} y={(y as number) + 6} textAnchor="middle" fontSize="17" fontWeight="900" fill="#fff">{n}</text>
            </g>
          ))}
          <ChipStack x={40} y={200} values={[50, 250]} />
          <g transform="translate(326 198)"><Chip value={500} size={44} /></g>
        </>
      )}

      {game === 'scratch' && (
        <>
          <g transform="rotate(-5 200 120)">
            <rect x="92" y="34" width="216" height="168" rx="16" fill="#2a1a05" stroke="#d4af37" strokeWidth="3" />
            <text x="200" y="66" textAnchor="middle" fontSize="21" fontWeight="900" fill="#ffd76a" letterSpacing="2">GOLDEN FORTUNE</text>
            {[0,1,2,3].map(r => [0,1].map(c => (
              <g key={`${r}-${c}`}>
                <rect x={116 + c * 88} y={80 + r * 30} width="80" height="24" rx="7" fill={r === 1 && c === 0 ? '#0d5c3a' : '#c8ccd4'} />
                {r === 1 && c === 0
                  ? <text x={156 + c * 88} y={97 + r * 30} textAnchor="middle" fontSize="15" fontWeight="900" fill="#2ee6a8">★ 1000</text>
                  : <text x={156 + c * 88} y={97 + r * 30} textAnchor="middle" fontSize="14" fontWeight="900" fill="#6b7280">?</text>}
              </g>
            )))}
          </g>
          <g transform="translate(300 168) rotate(18 30 30)"><GoldCoin side="heads" size={62} /></g>
          <ChipStack x={42} y={200} values={[100, 1000]} />
        </>
      )}

      {game === 'dice' && (
        <>
          <Stars n={16} seed={5} />
          <ellipse cx="200" cy="212" rx="190" ry="40" fill="#1d1038" stroke="#a78bfa" strokeWidth="1.6" opacity="0.9" />
          <g className="art-float" style={anim()}><Die x={146} y={112} size={104} faces={[6, 3, 5]} rot={-7} /></g>
          <g className="art-sway" style={anim()}><Die x={268} y={126} size={84} faces={[1, 4, 2]} rot={9} /></g>
          <ChipStack x={36} y={198} values={[50, 250]} />
          <g transform="translate(332 196)"><Chip value={500} size={44} /></g>
        </>
      )}

      {game === 'coin' && (
        <>
          <g stroke="#f5b921" strokeWidth="3" opacity="0.4" strokeLinecap="round" className="art-spin-slow" style={anim()}>
            {Array.from({ length: 12 }, (_, i) => {
              const [x1, y1] = polar(200, 116, 84, i * 30);
              const [x2, y2] = polar(200, 116, 104, i * 30);
              return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />;
            })}
          </g>
          <g transform="translate(126 42)" className="art-float" style={anim()}><GoldCoin side="heads" size={148} /></g>
          <g transform="translate(258 138) rotate(14 34 34)"><GoldCoin side="tails" size={68} /></g>
          <ChipStack x={40} y={198} values={[100, 1000]} />
        </>
      )}

      {game === 'plinko' && (
        <>
          {Array.from({ length: 8 }, (_, r) =>
            Array.from({ length: r + 3 }, (_, c) => {
              const x = 200 + (c - (r + 2) / 2) * 34;
              const y = 34 + r * 21;
              return <circle key={`${r}-${c}`} cx={x} cy={y} r="4.4" fill="#e8e2d2" stroke="#8a8272" strokeWidth="1" />;
            }))}
          <g className="art-float" style={anim()}>
            <circle cx="200" cy="16" r="11" fill="#e8262f" stroke="#7d0a18" strokeWidth="2" />
            <circle cx="196" cy="12" r="3.4" fill="#fff" opacity="0.85" />
          </g>
          {[0.5, 1, 2, 5, 2, 1, 0.5].map((m, i) => (
            <g key={i}>
              <rect x={86 + i * 33} y="204" width="30" height="26" rx="5"
                fill={m >= 5 ? '#b97e08' : m >= 2 ? '#0d7a5c' : '#14532d'} stroke="#ffe9a3" strokeWidth="1.2" />
              <text x={101 + i * 33} y="221" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="800"
                fontSize="11" fill="#fff">×{m}</text>
            </g>
          ))}
          <ChipStack x={26} y={196} values={[100, 500]} />
        </>
      )}

      {game === 'poker' && (
        <>
          <ellipse cx="200" cy="128" rx="186" ry="98" fill="#4a2c12" stroke="#2a1806" strokeWidth="3" />
          <ellipse cx="200" cy="128" rx="168" ry="84" fill="#0d5c3a" stroke="#c9a44a" strokeWidth="2.4" />
          <ellipse cx="200" cy="128" rx="140" ry="66" fill="none" stroke="#ffffff" strokeWidth="1.2" opacity="0.22" />
          <g className="art-float" style={anim()}>
            <g transform="translate(112 76) rotate(-6 26 36)"><PlayingCard rank="A" suit="hearts" width={54} /></g>
            <g transform="translate(164 70)"><PlayingCard rank="K" suit="hearts" width={54} /></g>
            <g transform="translate(216 76) rotate(6 26 36)"><PlayingCard rank="Q" suit="hearts" width={54} highlighted /></g>
          </g>
          <ChipStack x={52} y={182} values={[100, 500, 1000]} />
          <g transform="translate(312 182)"><Chip value={250} size={44} /></g>
          <g transform="translate(286 158)"><Chip value={100} size={38} /></g>
          <circle cx="200" cy="196" r="13" fill="#f8f5ec" stroke="#8a8272" strokeWidth="1.6" />
          <text x="200" y="201" textAnchor="middle" fontFamily="Georgia,serif" fontWeight="900" fontSize="13" fill="#1b1e2a">D</text>
        </>
      )}
    </svg>
  );
}
