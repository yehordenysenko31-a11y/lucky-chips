import React from 'react';
import Character, {
  type Appearance, type EquippedValue, type Item,
  ARCHETYPES, ARCHETYPE_GROUPS, SKIN_TONES, SKIN_TONE_ORDER, SKIN_TONE_NAMES,
  HAIR_COLORS, EYE_COLORS, HAIR_STYLES_M, HAIR_STYLES_F, FACE_SHAPES, BODY_TYPES,
  LIP_COLORS, TATTOO_NAMES, randomAppearance,
  HEIGHTS_CM, PIERCING_NAMES, MARK_NAMES, HAIR_ACCENT_STYLE_NAMES, TATTOO_COLORS, TATTOO_MOTIF_NAMES, OUTFIT_OPTIONS, ACCESSORY_OPTIONS, HAT_OPTIONS,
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
  const muscle = value.muscle ?? (f ? 0 : value.body >= 5 ? 2 : 1);
  const makeup = value.makeup ?? (f ? 1 : 0);
  const cheekbones = value.cheekbones ?? 1;
  const jaw = value.jaw ?? (f ? 0 : 1);
  const lashes = value.lashes ?? (f ? 1 : 0);
  // 10.7 effective values for old saved appearances
  const height = value.height ?? 2;
  const piercing = value.piercing ?? 0;
  const mark = value.mark ?? 0;
  const tattooColor = value.tattooColor ?? '#23283e';
  const tattooMotif = value.tattooMotif ?? 0;
  const hairAccent = value.hairAccent ?? '#7c2d4e';
  const hairAccentStyle = value.hairAccentStyle ?? 0;
  const [randomGender, setRandomGender] = React.useState<'m' | 'f' | 'any'>('any');
  const archetypeGroups = ARCHETYPE_GROUPS
    .map(group => ({
      group,
      items: ARCHETYPES.filter(p => p.group === group &&
        (group === 'Мем-образы' || p.appearance.gender === value.gender)),
    }))
    .filter(g => g.items.length > 0);
  const hairStyles = f ? HAIR_STYLES_F : HAIR_STYLES_M;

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
        hairStyle: HAIR_STYLES_F.some(h => h.v === value.hairStyle) ? value.hairStyle : 27,
      });
    } else {
      set({
        gender,
        muscle: value.muscle ?? 2,
        jaw: value.jaw ?? 2,
        hairStyle: HAIR_STYLES_M.some(h => h.v === value.hairStyle) ? value.hairStyle : 14,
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

      <Section title="Случайная внешность">
        <Choices
          options={[{ v: 'm' as const, name: 'Мужской' }, { v: 'f' as const, name: 'Женский' }, { v: 'any' as const, name: 'Любой' }]}
          value={randomGender} onPick={setRandomGender} />
      </Section>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5, marginTop: 10 }}>
        <button type="button" style={{ ...chip(false), padding: '9px 16px', fontSize: 14 }}
          onClick={() => onChange(randomAppearance(undefined, { gender: randomGender, exclude: value }))}>
          🎲 Случайная внешность{randomGender === 'm' ? ' — мужчина' : randomGender === 'f' ? ' — женщина' : ' — любой пол'}
        </button>
        <div style={{ fontSize: 12, color: '#b9b0a0', textAlign: 'center' }}>
          Каждый параметр выбирается равномерно из полного набора; один и тот же образ дважды подряд не выпадает.
        </div>
      </div>

      {archetypeGroups.map(({ group, items }) => (
        <Section key={group} title={group === 'Модели' ? `Модели — ${f ? 'женщины' : 'мужчины'}` : group}>
          {items.map(p => (
            <button key={`${group}-${p.name}`} type="button" title={p.name}
              style={{ ...chip(false), padding: 3, borderRadius: 16 }}
              onClick={() => onChange({ ...p.appearance })}>
              <Character appearance={p.appearance} size={52} variant="avatar" animate={false} bare />
              <div style={{ fontSize: 10.5, padding: '2px 4px 3px' }}>{p.name}</div>
            </button>
          ))}
        </Section>
      ))}

      <Section title="Оттенок кожи">
        {SKIN_TONE_ORDER.map(i => (
          <button key={i} type="button" title={SKIN_TONE_NAMES[i]} aria-label={`Оттенок кожи: ${SKIN_TONE_NAMES[i]}`}
            style={swatch(SKIN_TONES[i][1], value.skin === i)} onClick={() => set({ skin: i })} />
        ))}
      </Section>

      <Section title={`Причёска (${hairStyles.length} вариантов)`}>
        <Choices options={hairStyles.map(h => ({ v: h.v, name: h.name }))}
          value={value.hairStyle} onPick={hairStyle => set({ hairStyle })} />
      </Section>

      <Section title="Цвет волос">
        {HAIR_COLORS.map(c => (
          <button key={c} type="button" aria-label={`Цвет волос ${c}`}
            style={swatch(c, value.hairColor === c)} onClick={() => set({ hairColor: c })} />
        ))}
      </Section>

      <Section title="Прядь-акцент">
        <Choices options={opts(HAIR_ACCENT_STYLE_NAMES)} value={hairAccentStyle}
          onPick={v => set({ hairAccentStyle: v as Appearance['hairAccentStyle'] })} />
      </Section>
      <Section title="Цвет пряди-акцента">
        {HAIR_COLORS.map(c => (
          <button key={c} type="button" aria-label={`Цвет пряди-акцента ${c}`}
            style={swatch(c, hairAccent === c)}
            onClick={() => set({ hairAccent: c, hairAccentStyle: hairAccentStyle === 0 ? 1 : hairAccentStyle })} />
        ))}
      </Section>

      <Section title="Цвет глаз">
        {EYE_COLORS.map(c => (
          <button key={c} type="button" aria-label={`Цвет глаз ${c}`}
            style={swatch(c, value.eyeColor === c)} onClick={() => set({ eyeColor: c })} />
        ))}
      </Section>

      <Section title="Форма лица">
        <Choices options={FACE_SHAPES.map((fs, v) => ({ v, name: fs.name }))} value={value.faceShape}
          onPick={v => set({ faceShape: v })} />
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

      <Section title="Пирсинг">
        <Choices options={opts(PIERCING_NAMES)} value={piercing}
          onPick={v => set({ piercing: v as Appearance['piercing'] })} />
      </Section>
      <Section title="Отметка на лице">
        <Choices options={opts(MARK_NAMES)} value={mark}
          onPick={v => set({ mark: v as Appearance['mark'] })} />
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

      <Section title={`Рост — ${HEIGHTS_CM[height]} см`}>
        <Choices options={HEIGHTS_CM.map((cm, v) => ({ v, name: `${cm} см` }))} value={height}
          onPick={v => set({ height: v as Appearance['height'] })} />
      </Section>
      <Section title="Телосложение">
        <Choices options={opts(BODY_TYPES)} value={value.body}
          onPick={v => set({ body: v })} />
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
      <Section title="Базовый наряд">
        <Choices options={[{ v: '', name: 'По умолчанию' }, ...OUTFIT_OPTIONS]}
          value={value.outfit ?? ''}
          onPick={v => set({ outfit: v || undefined })} />
      </Section>
      <div style={{ fontSize: 12, color: '#b9b0a0', marginTop: 6 }}>
        {equipped?.clothing
          ? 'Сейчас надета одежда из гардероба — она перекрывает базовый наряд. Сними её в гардеробе, чтобы видеть выбранный здесь.'
          : 'Бесплатный наряд персонажа в портрете и 3D-мире. Купленная одежда из гардероба, когда надета, перекрывает его.'}
      </div>
      <Section title="Головной убор">
        <Choices options={[{ v: '', name: 'Нет' }, ...HAT_OPTIONS]}
          value={value.hat ?? ''}
          onPick={v => set({ hat: v || undefined })} />
      </Section>
      <div style={{ fontSize: 12, color: '#b9b0a0', marginTop: 6 }}>
        {equipped?.hat
          ? 'Сейчас надет головной убор из гардероба — он перекрывает выбранный здесь. Сними его в гардеробе, чтобы видеть этот.'
          : 'Бесплатный головной убор в портрете и 3D-мире. Купленный из гардероба, когда надет, перекрывает его.'}
      </div>
      <Section title="Базовый аксессуар">
        <Choices options={[{ v: '', name: 'Нет' }, ...ACCESSORY_OPTIONS]}
          value={({ glasses: 'glasses_aviator', chain: 'chain_gold', earrings: 'earrings_gold', watch: 'watch_classic' } as Record<string, string>)[value.accessory ?? ''] ?? value.accessory ?? ''}
          onPick={v => set({ accessory: v || undefined })} />
      </Section>
      <Section title="Второй аксессуар">
        <Choices options={[{ v: '', name: 'Нет' }, ...ACCESSORY_OPTIONS]}
          value={value.accessory2 ?? ''}
          onPick={v => set({ accessory2: v || undefined })} />
      </Section>
      <div style={{ fontSize: 12, color: '#b9b0a0', marginTop: 6 }}>
        Два бесплатных аксессуара в портрете и 3D-мире — например, серьги и ожерелье. Если оба одного вида (двое очков), покажется первый. Купленные очки, украшения и часы из гардероба, когда надеты, перекрывают базовые.
      </div>
      <Section title="Татуировка">
        <Choices options={opts(TATTOO_NAMES)} value={value.tattoo}
          onPick={v => set({ tattoo: v as Appearance['tattoo'] })} />
      </Section>
      <Section title="Мотив татуировки">
        <Choices options={opts(TATTOO_MOTIF_NAMES)} value={tattooMotif}
          onPick={v => set({ tattooMotif: v as Appearance['tattooMotif'] })} />
      </Section>
      <div style={{ fontSize: 12, color: '#b9b0a0', marginTop: 6 }}>
        {value.tattoo === 0
          ? 'Рисунок появится, когда выберешь место татуировки выше.'
          : 'Рисунок татуировки в портрете и 3D-мире; место и цвет выбираются отдельно.'}
      </div>
      <Section title="Цвет татуировки">
        {TATTOO_COLORS.map(c => (
          <button key={c} type="button" aria-label={`Цвет татуировки ${c}`}
            style={swatch(c, tattooColor === c)} onClick={() => set({ tattooColor: c })} />
        ))}
      </Section>
      <Section title="Веснушки">
        <Choices options={[{ v: 0, name: 'Нет' }, { v: 1, name: 'Есть' }]}
          value={value.freckles ? 1 : 0} onPick={v => set({ freckles: v === 1 })} />
      </Section>
    </div>
  );
}
