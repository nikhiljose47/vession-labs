import { describe, expect, it } from 'vitest';
import { downloadName, levelCode, shortCode, subjectCode, videoName } from '../file-name.mjs';

describe('download names', () => {
  it('puts readable words first, then the short codes', () => {
    expect(downloadName({ title: 'Radius and chord of a circle', level: 'Class 10', subject: 'Mathematics', locale: 'en-IN', aspect: '16:9', seconds: 252, part: 'MAIN', code: '7f3a9c', ext: 'ves' }))
      .toBe('Radius-and-chord-of-a-circle_C10-MAT-EN_16x9_4m12s_MAIN_7f3a9c.ves');
  });
  it('leaves out what is not known', () => {
    expect(downloadName({ title: '', ext: 'ves' })).toBe('Vession-lesson.ves');
    expect(downloadName({ title: 'Ohm’s law', level: 'Not given', subject: 'Not given', locale: '', seconds: null, ext: 'json' })).toBe('Ohms-law.json');
  });
  it('is safe on Windows, keeps other scripts, and cuts a long title at a word', () => {
    expect(downloadName({ title: '../a\\b: "c"? <d>|*', ext: 'ves' })).toBe('a-b-c-d.ves');
    expect(downloadName({ title: 'वृत्त की जीवा', ext: 'ves' })).toBe('वृत्त-की-जीवा.ves');
    const long = downloadName({ title: 'word '.repeat(60), ext: 'ves' }); expect(long.length).toBeLessThan(70); expect(long).toMatch(/word\.ves$/);
  });
  it('codes the audience and the subject', () => {
    expect(['Class 9', 'Level 8', 'Undergraduate, year 2', 'Postgraduate', 'Not given'].map(levelCode)).toEqual(['C9', 'L8', 'UG2', 'PG', '']);
    expect(['Physics', 'Social Science', '', undefined].map(subjectCode)).toEqual(['PHY', 'SS', '', '']);
  });
  it('gives the same lesson the same code and another lesson another', () => {
    expect(shortCode('job-1/lesson-1')).toMatch(/^[0-9a-f]{6}$/); expect(shortCode('a')).toBe(shortCode('a')); expect(shortCode('a')).not.toBe(shortCode('b'));
  });
  it('takes the size of a video from the exported file', () => {
    expect(videoName('Chords', 'lesson-x-720p-20261231T1200.mp4')).toMatch(/^Chords_720p_[0-9a-f]{6}\.mp4$/);
  });
});
