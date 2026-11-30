import type { CharacterParams } from '../core/types';

export interface CharProportions {
  total: number;
  legLen: number;
  torsoLen: number;
  neckLen: number;
  headR: number;
  hipY: number;
  spineY: number;
  chestY: number;
  shoulderY: number;
  neckY: number;
  headCY: number;
  shoulderX: number;
  upperArm: number;
  foreArm: number;
  handLen: number;
  armR: number;
  hipX: number;
  thighLen: number;
  shinLen: number;
  legR: number;
  ankleY: number;
}

export function charProportions(p: CharacterParams): CharProportions {
  const total = p.height;
  const legLen = total * 0.47 * p.legLength;
  const torsoLen = total * 0.32 * p.torsoLength;
  const neckLen = total * 0.045 * p.neckLength;
  const headR = total * 0.068 * p.headSize;
  const hipY = legLen;
  const spineY = hipY + torsoLen * 0.4;
  const chestY = hipY + torsoLen * 0.82;
  const shoulderY = chestY + torsoLen * 0.08;
  const neckY = hipY + torsoLen;
  const headCY = neckY + neckLen + headR * 0.9;
  const shoulderX = Math.max(0.1, total * 0.11 * p.shoulderWidth);
  const upperArm = total * 0.15 * p.armLength;
  const foreArm = total * 0.14 * p.armLength;
  const handLen = total * 0.05;
  const armR = total * 0.018 * p.armThickness;
  const hipX = Math.max(0.06, total * 0.055 * p.hipWidth);
  const thighLen = legLen * 0.52;
  const shinLen = legLen * 0.42;
  const legR = total * 0.028 * p.legThickness;
  const ankleY = hipY - thighLen - shinLen;
  return { total, legLen, torsoLen, neckLen, headR, hipY, spineY, chestY, shoulderY, neckY, headCY, shoulderX, upperArm, foreArm, handLen, armR, hipX, thighLen, shinLen, legR, ankleY };
}

export const DEFAULT_CHARACTER: CharacterParams = {
  height: 1.8,
  headSize: 1,
  neckLength: 1,
  shoulderWidth: 1,
  torsoLength: 1,
  belly: 0.15,
  armLength: 1,
  armThickness: 1,
  hipWidth: 1,
  legLength: 1,
  legThickness: 1,
  jawWidth: 1,
  eyeSize: 1,
  eyeSpacing: 1,
  eyeHeight: 0,
  noseSize: 1,
  mouthWidth: 1,
  mouthHeight: 0.1,
  lipThickness: 1,
  earSize: 1,
  browThickness: 1,
  hair: 'courte',
  hairColor: '#3a2a1c',
  top: 'tshirt',
  bottom: 'pantalon',
  shoes: true,
  skinColor: '#e2b091',
  topColor: '#4a90d9',
  bottomColor: '#39445c',
  eyeColor: '#4a3728'
};
