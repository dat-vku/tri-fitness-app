export type PosePoint = {
  x: number;
  y: number;
  visibility?: number;
  presence?: number;
};

export type SquatPhase =
  | "waiting"
  | "standing"
  | "descending"
  | "bottom"
  | "ascending";

export type SquatAnalysis = {
  reps: number;
  kneeAngle: number | null;
  phase: SquatPhase;
  feedback: string;
  countedRep: boolean;
};

const MIN_LANDMARK_CONFIDENCE = 0.4;
const SQUAT_BOTTOM_ANGLE = 110;
const SQUAT_STANDING_ANGLE = 155;
const REP_COOLDOWN_MS = 500;

export function calculateJointAngle(
  first: Pick<PosePoint, "x" | "y">,
  vertex: Pick<PosePoint, "x" | "y">,
  third: Pick<PosePoint, "x" | "y">
) {
  const firstVector = { x: first.x - vertex.x, y: first.y - vertex.y };
  const thirdVector = { x: third.x - vertex.x, y: third.y - vertex.y };
  const firstLength = Math.hypot(firstVector.x, firstVector.y);
  const thirdLength = Math.hypot(thirdVector.x, thirdVector.y);

  if (firstLength === 0 || thirdLength === 0) return null;

  const cosine =
    (firstVector.x * thirdVector.x + firstVector.y * thirdVector.y) /
    (firstLength * thirdLength);

  return Math.round(
    (Math.acos(Math.max(-1, Math.min(1, cosine))) * 180) / Math.PI
  );
}

function isVisible(point: PosePoint | undefined): point is PosePoint {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    return false;
  }
  return (
    (point.visibility ?? point.presence ?? 1) >= MIN_LANDMARK_CONFIDENCE
  );
}

function getKneeAngle(
  landmarks: PosePoint[],
  hipIndex: number,
  kneeIndex: number,
  ankleIndex: number
) {
  const hip = landmarks[hipIndex];
  const knee = landmarks[kneeIndex];
  const ankle = landmarks[ankleIndex];
  if (!isVisible(hip) || !isVisible(knee) || !isVisible(ankle)) return null;
  return calculateJointAngle(hip, knee, ankle);
}

export function getSquatKneeAngle(landmarks: PosePoint[]) {
  const leftAngle = getKneeAngle(landmarks, 23, 25, 27);
  const rightAngle = getKneeAngle(landmarks, 24, 26, 28);
  const availableAngles = [leftAngle, rightAngle].filter(
    (angle): angle is number => angle !== null
  );

  if (availableAngles.length === 0) return null;
  return Math.round(
    availableAngles.reduce((total, angle) => total + angle, 0) /
      availableAngles.length
  );
}

export function getSquatPoseConfidence(landmarks: PosePoint[]) {
  const confidenceValues = [23, 25, 27, 24, 26, 28].flatMap((index) => {
    const point = landmarks[index];
    const confidence = point?.visibility ?? point?.presence;
    return typeof confidence === "number" && Number.isFinite(confidence)
      ? [Math.max(0, Math.min(1, confidence))]
      : [];
  });

  if (confidenceValues.length === 0) return 0;
  return (
    confidenceValues.reduce((total, confidence) => total + confidence, 0) /
    confidenceValues.length
  );
}

export class SquatAnalyzer {
  private reps = 0;
  private phase: SquatPhase = "waiting";
  private lastRepAt = 0;

  update(kneeAngle: number | null, now = Date.now()): SquatAnalysis {
    let countedRep = false;
    let feedback = "Move back so your hips, knees, and ankles are visible.";

    if (kneeAngle !== null) {
      if (kneeAngle >= SQUAT_STANDING_ANGLE) {
        if (
          (this.phase === "ascending" || this.phase === "bottom") &&
          now - this.lastRepAt >= REP_COOLDOWN_MS
        ) {
          this.reps += 1;
          this.lastRepAt = now;
          countedRep = true;
        }
        this.phase = "standing";
        feedback = countedRep
          ? "Rep complete. Stand tall before the next one."
          : "Stand tall, then lower with control.";
      } else if (kneeAngle <= SQUAT_BOTTOM_ANGLE) {
        this.phase = "bottom";
        feedback = "Good depth. Push through your feet to stand.";
      } else if (this.phase === "bottom") {
        this.phase = "ascending";
        feedback = "Drive up through your feet.";
      } else if (this.phase === "waiting") {
        this.phase = "descending";
        feedback = "Lower until your thighs are near parallel, if comfortable.";
      } else if (this.phase === "standing") {
        this.phase = "descending";
        feedback = "Lower with control.";
      } else {
        feedback = "Keep lowering under control.";
      }
    }

    return {
      reps: this.reps,
      kneeAngle,
      phase: this.phase,
      feedback,
      countedRep,
    };
  }

  reset() {
    this.reps = 0;
    this.phase = "waiting";
    this.lastRepAt = 0;
  }
}
