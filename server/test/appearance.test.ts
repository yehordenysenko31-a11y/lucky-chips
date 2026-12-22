import { describe, it, expect } from 'vitest';
import { sanitizeAppearance } from '../src/appearance.js';

describe('sanitizeAppearance (10.7)', () => {
  it('keeps a full valid appearance incl. new 10.7 fields', () => {
    const a = {
      gender: 'f', skin: 2, faceShape: 3, hairStyle: 27, hairColor: '#7A5230',
      eyeColor: '#2e7a5a', eyeShape: 0, brows: 1, nose: 0, lips: 2, beard: 0,
      mustache: false, body: 2, tattoo: 9, freckles: true, bust: 2, muscle: 1,
      makeup: 3, cheekbones: 2, jaw: 0, lashes: 2, lipColor: '#a83a4e',
      outfit: 'dress_elegant', accessory: 'glasses',
      height: 4, piercing: 1, mark: 3, tattooColor: '#8e2f3f', tattooMotif: 3,
      hairAccent: '#c65a2e', hairAccentStyle: 2,
    };
    expect(sanitizeAppearance(a)).toEqual({ ...a, hairColor: '#7a5230' });
  });

  it('old appearance without 10.7 fields passes through unchanged', () => {
    const old = { gender: 'm', skin: 2, hairStyle: 1, hairColor: '#6e4423', body: 4, tattoo: 0, lipColor: '' };
    expect(sanitizeAppearance(old)).toEqual(old);
  });

  it('clamps numbers into renderable ranges and rounds', () => {
    expect(sanitizeAppearance({
      skin: 99, faceShape: -3, hairStyle: 1000, body: 7.6, tattoo: -1,
      height: 42, piercing: 9, mark: -2, hairAccentStyle: 7, beard: 2.4, tattooMotif: 99,
    })).toEqual({
      skin: 9, faceShape: 0, hairStyle: 31, body: 7, tattoo: 0,
      height: 4, piercing: 4, mark: 0, hairAccentStyle: 2, beard: 2, tattooMotif: 7,
    });
  });

  it('drops unknown fields and garbage types', () => {
    expect(sanitizeAppearance({
      gender: 'x', skin: '2', hairColor: 'red', eyeColor: '#12345',
      tattooColor: 'url(javascript:alert(1))', hairAccent: 123,
      lipColor: 'pink', outfit: 'a b; DROP TABLE users', accessory: 'x'.repeat(64),
      mustache: 'yes', freckles: 1, height: Number.NaN, piercing: Infinity,
      balance: 999999, isAdmin: true, nested: { evil: true }, list: [1, 2],
    })).toEqual({});
  });

  it('keeps 10.7 base outfit keys chosen in the editor', () => {
    for (const outfit of ['jacket_denim', 'jacket_leather', 'suit_burgundy',
      'coat_camel', 'dress_emerald', 'dress_black'])
      expect(sanitizeAppearance({ gender: 'f', outfit })).toEqual({ gender: 'f', outfit });
  });

  it('keeps 10.8 festive sweater and Santa hat keys chosen in the editor', () => {
    expect(sanitizeAppearance({ gender: 'm', outfit: 'sweater_festive', hat: 'santa_hat' }))
      .toEqual({ gender: 'm', outfit: 'sweater_festive', hat: 'santa_hat' });
  });

  it('keeps 10.7 base accessory keys chosen in the editor', () => {
    for (const accessory of ['glasses_aviator', 'glasses_round', 'glasses_heart', 'monocle',
      'earrings_gold', 'earrings_pearl', 'chain_gold', 'chain_silver',
      'necklace_pearl', 'watch_classic', 'watch_gold'])
      expect(sanitizeAppearance({ gender: 'm', accessory })).toEqual({ gender: 'm', accessory });
  });

  it('keeps 10.7 base hat and second accessory keys chosen in the editor', () => {
    for (const hat of ['cap_black', 'beanie', 'beret', 'fedora_black',
      'panama', 'top_hat', 'cowboy', 'ushanka'])
      expect(sanitizeAppearance({ gender: 'm', hat })).toEqual({ gender: 'm', hat });
    expect(sanitizeAppearance({ gender: 'f', accessory: 'earrings_pearl', accessory2: 'necklace_pearl' }))
      .toEqual({ gender: 'f', accessory: 'earrings_pearl', accessory2: 'necklace_pearl' });
    expect(sanitizeAppearance({ hat: 'x'.repeat(64), accessory2: 'a b' })).toEqual({});
  });

  it('normalizes legacy gender values', () => {
    expect(sanitizeAppearance({ gender: 'female' })).toEqual({ gender: 'f' });
    expect(sanitizeAppearance({ gender: 'male' })).toEqual({ gender: 'm' });
  });

  it('non-object input becomes empty appearance', () => {
    for (const v of [null, undefined, 42, 'm', [1, 2, 3], true])
      expect(sanitizeAppearance(v)).toEqual({});
  });
});
