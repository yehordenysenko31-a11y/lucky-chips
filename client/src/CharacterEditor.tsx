import React from 'react';
import Character, {
  type Appearance, type EquippedValue, type Item,
  PRESETS, SKIN_TONES, HAIR_COLORS, EYE_COLORS, HAIR_STYLES, LIP_COLORS, TATTOO_NAMES,
  randomAppearance,
} from './Character';

export interface CharacterEditorProps {
  value: Appearance;
  onChange: (next: Appearance) => void;
  equipped?: Record<string, EquippedValue>;
  items?: Item[];
}

const gold = '#d4af37';
const chip = (active: boolean): React.CSSProperties => ({
  padding: '7px 12px', borderRadius: 999, fontSize: 13, fontWeight: 700, cursor: 'pointer',
  border: `1px solid ${active ? gold : 'rgba(255,255,255,.16)'}`,
  background: active ? 'linear-gradient(180deg,#f3d27a,#c9a227)' : 'rgba(255,255,255,.05)',
  color: active ? '#241a04' : '#e8e2d4', whiteSpace: 'nowrap',
});
const label: React.CSSProperties = {
  fontSize: 12, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase',
  color: '#b9b0a0', margin: '14px 0 7px',
};
const row: React.CSSProperties = { display: 'flex', gap: 7, flexWrap: 'wrap' };
const swatch = (c: string, active: boolean): React.CSSProperties => ({
  width: 32, height: 32, borderRadius: '50%', cursor: 'pointer', flex: 'none',
  background: c, border: active ? `3px solid ${gold}` : '2px solid rgba(255,255,255,.25)',
  boxShadow: active ? `0 0 0 2px #14141c, 0 0 12px ${gold}66` : 'none',
});

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <div><div style={label}>{title}</div><div style={row}>{children}</div></div>;
}

function Choices<T extends string | number>({ options, value, onPick }:
  { options: { v: T; name: string }[]; value: T; onPick: (v: T) => void }) {
  return <>{options.map(o => (
    <button key={String(o.v)} type="button" style={chip(o.v === value)} onClick={() => onPick(o.v)}>{o.name}</button>
  ))}</>;
}

export default function CharacterEditor({ value, onChange, equipped, items }: CharacterEditorProps) {
  // tolerate legacy 'female'/'male' values in saved appearances
  value = { ...value, gender: (value.gender as string) === 'f' || (value.gender as string) === 'female' ? 'f' : 'm' };
  const set = (patch: Partial<Appearance>) => onChange({ ...value, ...patch });
  const opts = (names: string[]) => names.map((name, v) => ({ v, name }));
  const f = value.gender === 'f';
  // effective values for old saved appearances that lack the new fields
  const bust = value.bust ?? 1;
  const muscle = value.muscle ?? value.body;
  const makeup = value.makeup ?? (f ? 1 : 0);
  const cheekbones = value.cheekbones ?? 1;
  const jaw = value.jaw ?? (f ? 0 : 1);
  const lashes = value.lashes ?? (f ? 1 : 0);
  const presets = PRESETS.filter(p => p.appearance.gender === value.gender);

  const switchGender = (gender: 'm' | 'f') => {
    if (gender === value.gender) return;
    if (gender === 'f') {
      set({
        gender, beard: 0, mustache: false,
        bust: value.bust ?? 2,
        makeup: value.makeup || 2,
        lashes: value.lashes || 2,
        lipColor: value.lipColor || '#c05a68',
        lips: value.lips === 0 ? 2 : value.lips,
        hairStyle: value.hairStyle === 11 || value.hairStyle === 3 ? 4 : value.hairStyle,
      });
    } else {
      set({
        gender,
        muscle: value.muscle ?? 2,
        jaw: value.jaw ?? 2,
        hairStyle: value.hairStyle === 6 ? 1 : value.hairStyle,
      });
    }
  };

  return (
    <div style={{ maxWidth: 460, margin: '0 auto', padding: '4px 2px 12px' }}>
      <Character appearance={value} equipped={equipped} items={items} size={208} variant="bust" />

      <Section title="Пол">
        <Choices options={[{ v: 'm' as const, name: 'Мужчина' }, { v: 'f' as const, name: 'Женщина' }]}
          value={value.gender} onPick={switchGender} />
      </Section>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, marginTop: 14 }}>
        <button type="button" style={{ ...chip(false), padding: '9px 16px', fontSize: 14 }}
          onClick={() => onChange(randomAppearance(undefined, value.gender))}>
          🎲 Случайная внешность — только {f ? 'женщина' : 'мужчина'}
        </button>
        <div style={{ fontSize: 12, color: '#b9b0a0', textAlign: 'center' }}>
          Случайность сохраняет выбранный пол: {f ? 'генерируются только женские образы' : 'генерируются только мужские образы'}.
        </div>
      </div>

      <Section title={`Готовые образы — ${f ? 'женщины' : 'мужчины'}`}>
        {presets.map(p => (
          <button key={p.name} type="button" title={p.name}
            style={{ ...chip(false), padding: 3, borderRadius: 16 }}
            onClick={() => onChange({ ...p.appearance })}>
            <Character appearance={p.appearance} size={52} variant="avatar" animate={false} bare />
            <div style={{ fontSize: 10.5, padding: '2px 4px 3px' }}>{p.name}</div>
          </button>
        ))}
      </Section>

      <Section title="Оттенок кожи">
        {SKIN_TONES.map((t, i) => (
          <button key={i} type="button" aria-label={`Оттенок кожи ${i + 1}`}
            style={swatch(t[1], value.skin === i)} onClick={() => set({ skin: i })} />
        ))}
      </Section>

      <Section title="Причёска">
        <Choices options={opts(HAIR_STYLES)} value={value.hairStyle} onPick={hairStyle => set({ hairStyle })} />
      </Section>

      <Section title="Цвет волос">
        {HAIR_COLORS.map(c => (
          <button key={c} type="button" aria-label={`Цвет волос ${c}`}
            style={swatch(c, value.hairColor === c)} onClick={() => set({ hairColor: c })} />
        ))}
      </Section>

      <Section title="Цвет глаз">
        {EYE_COLORS.map(c => (
          <button key={c} type="button" aria-label={`Цвет глаз ${c}`}
            style={swatch(c, value.eyeColor === c)} onClick={() => set({ eyeColor: c })} />
        ))}
      </Section>

      <Section title="Форма лица">
        <Choices options={opts(['Овальное', 'Круглое', 'Угловатое'])} value={value.faceShape}
          onPick={v => set({ faceShape: v as Appearance['faceShape'] })} />
      </Section>
      <Section title="Глаза">
        <Choices options={opts(['Миндалевидные', 'Круглые', 'Узкие'])} value={value.eyeShape}
          onPick={v => set({ eyeShape: v as Appearance['eyeShape'] })} />
      </Section>
      {f && (
        <Section title="Ресницы">
          <Choices options={opts(['Натуральные', 'Длинные', 'Очень длинные'])} value={lashes}
            onPick={v => set({ lashes: v as Appearance['lashes'] })} />
        </Section>
      )}
      <Section title="Брови">
        <Choices options={opts(['Прямые', 'Дугами', 'Густые'])} value={value.brows}
          onPick={v => set({ brows: v as Appearance['brows'] })} />
      </Section>
      <Section title="Скулы">
        <Choices options={opts(['Мягкие', 'Выраженные', 'Скульптурные'])} value={cheekbones}
          onPick={v => set({ cheekbones: v as Appearance['cheekbones'] })} />
      </Section>
      <Section title="Челюсть">
        <Choices options={opts(['Мягкая', 'Выраженная', 'Сильная'])} value={jaw}
          onPick={v => set({ jaw: v as Appearance['jaw'] })} />
      </Section>
      <Section title="Нос">
        <Choices options={opts(['Маленький', 'Прямой', 'Широкий'])} value={value.nose}
          onPick={v => set({ nose: v as Appearance['nose'] })} />
      </Section>
      <Section title="Губы">
        <Choices options={opts(['Тонкие', 'Средние', 'Полные'])} value={value.lips}
          onPick={v => set({ lips: v as Appearance['lips'] })} />
      </Section>
      {f && (
        <>
          <Section title="Макияж">
            <Choices options={opts(['Нет', 'Лёгкий', 'Выразительный', 'Вечерний'])} value={makeup}
              onPick={v => set({ makeup: v as Appearance['makeup'] })} />
          </Section>
          <Section title="Цвет губ">
            <button type="button" style={chip(!value.lipColor)} onClick={() => set({ lipColor: '' })}>
              Натуральный
            </button>
            {LIP_COLORS.map(c => (
              <button key={c} type="button" aria-label={`Цвет губ ${c}`}
                style={swatch(c, value.lipColor === c)} onClick={() => set({ lipColor: c })} />
            ))}
          </Section>
        </>
      )}

      {value.gender === 'm' && (
        <>
          <Section title="Борода">
            <Choices options={opts(['Нет', 'Щетина', 'Короткая', 'Густая'])} value={value.beard}
              onPick={v => set({ beard: v as Appearance['beard'] })} />
          </Section>
          <Section title="Усы">
            <Choices options={[{ v: 0, name: 'Нет' }, { v: 1, name: 'Есть' }]}
              value={value.mustache ? 1 : 0} onPick={v => set({ mustache: v === 1 })} />
          </Section>
        </>
      )}

      <Section title="Телосложение">
        <Choices options={opts(['Стройное', 'Обычное', 'Крепкое'])} value={value.body}
          onPick={v => set({ body: v as Appearance['body'] })} />
      </Section>
      {f ? (
        <Section title="Грудь">
          <Choices options={opts(['Аккуратная', 'Средняя', 'Выразительная', 'Очень выразительная'])} value={bust}
            onPick={v => set({ bust: v as Appearance['bust'] })} />
        </Section>
      ) : (
        <Section title="Мускулы">
          <Choices options={opts(['Обычные', 'Спортивные', 'Атлетичные', 'Бодибилдер'])} value={muscle}
            onPick={v => set({ muscle: v as Appearance['muscle'] })} />
        </Section>
      )}
      <Section title="Татуировка">
        <Choices options={opts(TATTOO_NAMES)} value={value.tattoo}
          onPick={v => set({ tattoo: v as Appearance['tattoo'] })} />
      </Section>
      <Section title="Веснушки">
        <Choices options={[{ v: 0, name: 'Нет' }, { v: 1, name: 'Есть' }]}
          value={value.freckles ? 1 : 0} onPick={v => set({ freckles: v === 1 })} />
      </Section>
    </div>
  );
}
