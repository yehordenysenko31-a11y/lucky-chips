import React from 'react';
import Character, {
  type Appearance, type EquippedValue, type Item,
  PRESETS, SKIN_TONES, HAIR_COLORS, EYE_COLORS, HAIR_STYLES, randomAppearance,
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
  const set = (patch: Partial<Appearance>) => onChange({ ...value, ...patch });
  const opts = (names: string[]) => names.map((name, v) => ({ v, name }));

  return (
    <div style={{ maxWidth: 460, margin: '0 auto', padding: '4px 2px 12px' }}>
      <Character appearance={value} equipped={equipped} items={items} size={208} variant="bust" />

      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 12 }}>
        <button type="button" style={chip(false)}
          onClick={() => onChange(randomAppearance())}>🎲 Случайная внешность</button>
      </div>

      <Section title="Готовые образы">
        {PRESETS.map(p => (
          <button key={p.name} type="button" title={p.name}
            style={{ ...chip(false), padding: 3, borderRadius: 16 }}
            onClick={() => onChange({ ...p.appearance })}>
            <Character appearance={p.appearance} size={52} variant="avatar" animate={false} bare />
            <div style={{ fontSize: 10.5, padding: '2px 4px 3px' }}>{p.name}</div>
          </button>
        ))}
      </Section>

      <Section title="Пол">
        <Choices options={[{ v: 'm' as const, name: 'Мужчина' }, { v: 'f' as const, name: 'Женщина' }]}
          value={value.gender}
          onPick={gender => set(gender === 'f' ? { gender, beard: 0, mustache: false } : { gender })} />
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
      <Section title="Брови">
        <Choices options={opts(['Прямые', 'Дугами', 'Густые'])} value={value.brows}
          onPick={v => set({ brows: v as Appearance['brows'] })} />
      </Section>
      <Section title="Нос">
        <Choices options={opts(['Маленький', 'Прямой', 'Широкий'])} value={value.nose}
          onPick={v => set({ nose: v as Appearance['nose'] })} />
      </Section>
      <Section title="Губы">
        <Choices options={opts(['Тонкие', 'Средние', 'Полные'])} value={value.lips}
          onPick={v => set({ lips: v as Appearance['lips'] })} />
      </Section>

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
      <Section title="Татуировка">
        <Choices options={opts(['Нет', 'На шее', 'Рукав', 'На лице'])} value={value.tattoo}
          onPick={v => set({ tattoo: v as Appearance['tattoo'] })} />
      </Section>
      <Section title="Веснушки">
        <Choices options={[{ v: 0, name: 'Нет' }, { v: 1, name: 'Есть' }]}
          value={value.freckles ? 1 : 0} onPick={v => set({ freckles: v === 1 })} />
      </Section>
    </div>
  );
}
