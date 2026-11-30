import { advanceBall, type BallState } from './ballistics';

export function crossesNetBelowCord(
  before: BallState,
  after: BallState,
  elapsedSeconds: number,
  netHeight: number,
): boolean {
  const crossedPlane =
    before.position.z * after.position.z < 0 ||
    (before.position.z !== 0 && Math.sign(after.position.z) !== Math.sign(before.position.z));
  if (!crossedPlane) return false;

  const fraction = Math.abs(before.position.z) / (Math.abs(before.position.z) + Math.abs(after.position.z) + 1e-9);
  const ballAtNet = advanceBall(before, elapsedSeconds * fraction);
  return ballAtNet.position.y < netHeight && ballAtNet.position.y > -0.5;
}
