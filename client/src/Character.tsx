export interface Item {
  id: string; name: string; category: string; rarity: string;
  priceChips: number; pricePearls: number; levelReq: number;
  visual: { icon: string; c1: string; c2: string; variant?: string; hue?: number };
}

/** Semi-realistic stylish SVG silhouette with equip slots. */
export default function Character({ equipped, items, size = 190 }: { equipped: Record<string, string>; items: Item[]; size?: number }) {
  const byId = new Map(items.map(i => [i.id, i]));
  const get = (slot: string) => (equipped[slot] ? byId.get(equipped[slot]) : undefined);
  const clothing = get('clothing'), glasses = get('glasses'), hat = get('hat'),
    jewelry = get('jewelry'), accessory = get('accessory'), bg = get('background'),
    frame = get('frame'), avatar = get('avatar'), emoji = get('emoji'),
    mask = get('mask'), watch = get('watch');
  const suit = clothing?.visual.c1 ?? '#23232e';
  const accent = clothing?.visual.c2 ?? '#d4af37';
  const bg1 = bg?.visual.c1 ?? '#14141c';
  const bg2 = bg?.visual.c2 ?? '#d4af37';
  const uid = Math.random().toString(36).slice(2, 7);

  return (
    <div className={`character-wrap ${avatar ? 'avatar-anim-' + avatar.visual.icon : ''}`}
      style={{ width: size, height: size, borderColor: frame?.visual.c1 ?? 'rgba(212,175,55,.35)' }}>
      <svg viewBox="0 0 200 200" width={size} height={size} role="img" aria-label="Персонаж">
        <defs>
          <radialGradient id={`bg-${uid}`} cx="50%" cy="32%" r="80%">
            <stop offset="0%" stopColor={bg2} stopOpacity="0.35" />
            <stop offset="55%" stopColor={bg1} />
            <stop offset="100%" stopColor="#08080c" />
          </radialGradient>
          <linearGradient id={`suit-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={suit} />
            <stop offset="100%" stopColor="#0a0a10" />
          </linearGradient>
          <linearGradient id={`skin-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e8c39a" />
            <stop offset="100%" stopColor="#b98a5e" />
          </linearGradient>
        </defs>
        <rect width="200" height="200" fill={`url(#bg-${uid})`} />
        <circle cx="100" cy="86" r="58" fill="none" stroke={bg2} strokeOpacity="0.25" strokeWidth="1" />
        {/* torso / clothing */}
        <path d="M100 108 C66 108 44 128 38 200 L162 200 C156 128 134 108 100 108 Z" fill={`url(#suit-${uid})`} />
        {clothing?.visual.icon === 'dress' ? (
          <path d="M84 112 L100 150 L116 112 L108 200 L92 200 Z" fill={accent} opacity="0.85" />
        ) : clothing?.visual.icon === 'hoodie' ? (
          <>
            <path d="M76 112 Q100 132 124 112 L120 128 Q100 144 80 128 Z" fill={accent} opacity="0.7" />
            <rect x="82" y="168" width="36" height="20" rx="4" fill="none" stroke={accent} strokeOpacity="0.6" />
          </>
        ) : (
          <>
            <path d="M84 110 L100 146 L116 110 L108 108 L100 124 L92 108 Z" fill="#f2ead8" />
            <path d="M84 110 L100 146 L92 200 L70 200 C72 150 76 124 84 110Z" fill={suit} opacity="0.9" />
            <path d="M116 110 L100 146 L108 200 L130 200 C128 150 124 124 116 110Z" fill={suit} opacity="0.9" />
            <path d="M97 126 L103 126 L101 152 L99 152 Z" fill={accent} />
            <circle cx="100" cy="122" r="3.5" fill={accent} />
          </>
        )}
        {/* neck + head */}
        <rect x="91" y="92" width="18" height="20" rx="6" fill="#c99a6b" />
        <ellipse cx="100" cy="70" rx="27" ry="32" fill={`url(#skin-${uid})`} />
        <path d="M73 66 C72 42 86 34 100 34 C116 34 128 44 127 66 C124 50 114 44 100 44 C86 44 76 50 73 66Z" fill="#241a12" />
        <ellipse cx="90" cy="72" rx="3" ry="2" fill="#2a1c10" />
        <ellipse cx="110" cy="72" rx="3" ry="2" fill="#2a1c10" />
        <path d="M92 88 Q100 93 108 88" stroke="#8a5a3a" strokeWidth="2" fill="none" strokeLinecap="round" />
        {/* jewelry */}
        {jewelry && (jewelry.visual.icon === 'pearls' ? (
          <g fill={jewelry.visual.c1}>{[-18,-12,-6,0,6,12,18].map(dx => <circle key={dx} cx={100+dx} cy={112 + Math.abs(dx) * -0.25 + 8} r="3" />)}</g>
        ) : jewelry.visual.icon === 'watch' ? (
          <g><rect x="140" y="168" width="16" height="22" rx="4" fill={jewelry.visual.c2} stroke={jewelry.visual.c1} /><circle cx="148" cy="179" r="6" fill="#f2ead8" /></g>
        ) : (
          <g>
            <path d="M80 108 Q100 128 120 108" stroke={jewelry.visual.c1} strokeWidth="3.5" fill="none" />
            {jewelry.visual.icon === 'pendant' && <path d="M100 122 L106 132 L100 142 L94 132Z" fill={jewelry.visual.c1} />}
          </g>
        ))}
        {/* glasses */}
        {glasses && (
          <g stroke={glasses.visual.c1} strokeWidth="2.5" fill={glasses.visual.c2} fillOpacity="0.75">
            {glasses.visual.icon === 'heart' ? (
              <>
                <path d="M90 66 C84 58 74 64 78 72 C81 78 90 82 90 82 C90 82 99 78 102 72 C106 64 96 58 90 66Z" transform="translate(-2,0) scale(0.92) translate(8,4)" />
                <path d="M90 66 C84 58 74 64 78 72 C81 78 90 82 90 82 C90 82 99 78 102 72 C106 64 96 58 90 66Z" transform="translate(18,0) scale(0.92) translate(8,4)" />
              </>
            ) : glasses.visual.icon === 'round' ? (
              <><circle cx="89" cy="71" r="10" /><circle cx="111" cy="71" r="10" /><path d="M99 71 L101 71" /></>
            ) : (
              <><path d="M76 64 L98 64 L95 80 Q86 84 79 79 Z" /><path d="M102 64 L124 64 L121 79 Q114 84 105 80 Z" /><path d="M98 66 L102 66" fill="none" /></>
            )}
          </g>
        )}
        {/* hat */}
        {hat && (hat.visual.icon === 'crown' ? (
          <path d="M76 44 L80 24 L92 38 L100 20 L108 38 L120 24 L124 44 Q100 50 76 44Z" fill={hat.visual.c1} stroke={hat.visual.c2} />
        ) : hat.visual.icon === 'halo' ? (
          <ellipse cx="100" cy="26" rx="22" ry="6" fill="none" stroke={hat.visual.c1} strokeWidth="4" opacity="0.9" />
        ) : hat.visual.icon === 'top' ? (
          <g><rect x="80" y="8" width="40" height="36" rx="3" fill={hat.visual.c1} /><rect x="80" y="36" width="40" height="7" fill={hat.visual.c2} /><ellipse cx="100" cy="46" rx="34" ry="6" fill={hat.visual.c1} /></g>
        ) : hat.visual.icon === 'cap' ? (
          <g><path d="M74 50 C76 32 124 32 126 50 L74 50Z" fill={hat.visual.c1} /><path d="M118 50 Q142 48 146 56 Q128 60 118 56Z" fill={hat.visual.c2} /></g>
        ) : (
          <g><path d="M78 48 C80 30 120 30 122 48Z" fill={hat.visual.c1} /><rect x="78" y="42" width="44" height="6" fill={hat.visual.c2} /><ellipse cx="100" cy="50" rx="40" ry="7" fill={hat.visual.c1} /></g>
        ))}
        {/* accessory */}
        {accessory && (accessory.visual.icon === 'cane' ? (
          <g stroke={accessory.visual.c1} strokeWidth="5" strokeLinecap="round"><path d="M158 200 L150 128" /><circle cx="150" cy="122" r="8" fill={accessory.visual.c2} stroke="none" /></g>
        ) : accessory.visual.icon === 'fan' ? (
          <path d="M146 176 L122 138 A34 34 0 0 1 172 142 Z" fill={accessory.visual.c1} opacity="0.9" stroke={accessory.visual.c2} />
        ) : accessory.visual.icon === 'chips' ? (
          <g>{[0,1,2,3].map(i => <g key={i}><ellipse cx="152" cy={188 - i * 9} rx="17" ry="6" fill={i % 2 ? accessory.visual.c2 : accessory.visual.c1} stroke="#0a0a10" strokeDasharray="4 3" /></g>)}</g>
        ) : (
          <g fill={accessory.visual.c1}><ellipse cx="46" cy="182" rx="11" ry="15" /><ellipse cx="154" cy="182" rx="11" ry="15" /></g>
        ))}
        {mask && (
          <g>
            <path d="M72 68 Q100 52 128 68 Q126 86 112 84 Q104 76 100 76 Q96 76 88 84 Q74 86 72 68Z"
              fill={mask.visual.c1} stroke={mask.visual.c2} strokeWidth="2" />
            <ellipse cx="89" cy="71" rx="6" ry="3.4" fill="#0a0a10" />
            <ellipse cx="111" cy="71" rx="6" ry="3.4" fill="#0a0a10" />
            <circle cx="100" cy="60" r="3" fill={mask.visual.c2} />
          </g>
        )}
        {watch && (
          <g>
            <rect x="138" y="164" width="18" height="26" rx="5" fill={watch.visual.c2} stroke={watch.visual.c1} strokeWidth="2" />
            <circle cx="147" cy="177" r="7.5" fill="#f6efdd" stroke={watch.visual.c1} />
            <path d="M147 177 L147 171 M147 177 L151 179" stroke="#222" strokeWidth="1.6" strokeLinecap="round" />
          </g>
        )}
      </svg>
      {emoji && <div className="character-emoji">{emoji.visual.icon}</div>}
    </div>
  );
}
