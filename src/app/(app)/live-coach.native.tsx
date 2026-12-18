import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@clerk/clerk-expo";
import { router, useFocusEffect } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Speech from "expo-speech";
import {
  Camera,
  useCameraDevice,
  useCameraPermission,
} from "react-native-vision-camera";
import {
  Delegate,
  KnownPoseLandmarks,
  RunningMode,
  usePoseDetection,
  type Landmark,
  type PoseDetectionResultBundle,
  type ViewCoordinator,
} from "react-native-mediapipe-posedetection";
import {
  AiCoachEventManager,
  type AiCoachEventStatus,
} from "@/lib/aiCoachEventManager";
import {
  getSquatKneeAngle,
  getSquatPoseConfidence,
  SquatAnalyzer,
  type SquatAnalysis,
} from "@/lib/squatAnalysis";

type SkeletonPoint = { x: number; y: number };
type SkeletonState = Partial<Record<number, SkeletonPoint>>;

const SKELETON_CONNECTIONS = [
  [KnownPoseLandmarks.leftShoulder, KnownPoseLandmarks.rightShoulder],
  [KnownPoseLandmarks.leftShoulder, KnownPoseLandmarks.leftHip],
  [KnownPoseLandmarks.rightShoulder, KnownPoseLandmarks.rightHip],
  [KnownPoseLandmarks.leftHip, KnownPoseLandmarks.rightHip],
  [KnownPoseLandmarks.leftHip, KnownPoseLandmarks.leftKnee],
  [KnownPoseLandmarks.rightHip, KnownPoseLandmarks.rightKnee],
  [KnownPoseLandmarks.leftKnee, KnownPoseLandmarks.leftAnkle],
  [KnownPoseLandmarks.rightKnee, KnownPoseLandmarks.rightAnkle],
];

const initialAnalysis: SquatAnalysis = {
  reps: 0,
  kneeAngle: null,
  phase: "waiting",
  feedback: "Move back so your hips, knees, and ankles are visible.",
  countedRep: false,
};

function toSkeleton(
  landmarks: Landmark[],
  result: PoseDetectionResultBundle,
  coordinator: ViewCoordinator
): SkeletonState {
  const frame = coordinator.getFrameDims(result);
  const indices = Array.from(
    new Set(SKELETON_CONNECTIONS.flat())
  );

  return Object.fromEntries(
    indices.flatMap((index) => {
      const landmark = landmarks[index];
      if (!landmark || (landmark.visibility ?? 1) < 0.4) return [];
      const point = coordinator.convertPoint(frame, landmark);
      return [[index, point]];
    })
  );
}

export default function LiveCoachScreen() {
  const { getToken } = useAuth();
  const [isFocused, setIsFocused] = useState(false);
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice("back");
  const analyzer = useRef(new SquatAnalyzer());
  const [analysis, setAnalysis] = useState(initialAnalysis);
  const [poseConfidence, setPoseConfidence] = useState(0);
  const [skeleton, setSkeleton] = useState<SkeletonState>({});
  const [isRunning, setIsRunning] = useState(false);
  const [isFinished, setIsFinished] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [cameraError, setCameraError] = useState("");
  const [aiMessage, setAiMessage] = useState("");
  const [aiStatus, setAiStatus] = useState<AiCoachEventStatus>("idle");
  const voiceEnabledRef = useRef(voiceEnabled);
  const sessionId = useMemo(
    () => `squat-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    []
  );
  const manager = useMemo(
    () =>
      new AiCoachEventManager({
        sessionId,
        onFeedback: (feedback) => {
          setAiMessage(feedback.message);
          if (voiceEnabledRef.current && feedback.speak) {
            Speech.speak(feedback.message);
          }
        },
        onStatus: (status, message) => {
          setAiStatus(status);
          if (message) setAiMessage(message);
        },
      }),
    [sessionId]
  );

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
    if (!voiceEnabled) Speech.stop();
  }, [voiceEnabled]);

  useFocusEffect(
    useCallback(() => {
      setIsFocused(true);
      return () => setIsFocused(false);
    }, [])
  );

  useEffect(() => () => {
    manager.dispose();
    Speech.stop();
  }, [manager]);

  useEffect(() => {
    if (!isRunning || isFinished) return;
    const timer = setInterval(
      () => setElapsedSeconds((seconds) => seconds + 1),
      1000
    );
    return () => clearInterval(timer);
  }, [isRunning, isFinished]);

  const onPoseResults = useCallback(
    (result: PoseDetectionResultBundle, coordinator: ViewCoordinator) => {
      const landmarks = result.results[0]?.landmarks[0];
      if (!landmarks) {
        setSkeleton({});
        setPoseConfidence(0);
        setAnalysis(analyzer.current.update(null));
        return;
      }

      setSkeleton(toSkeleton(landmarks, result, coordinator));
      setPoseConfidence(getSquatPoseConfidence(landmarks));
      const next = analyzer.current.update(getSquatKneeAngle(landmarks));
      setAnalysis(next);
      if (
        next.countedRep &&
        voiceEnabledRef.current &&
        (next.reps === 1 || next.reps % 5 === 0)
      ) {
        Speech.speak(`Rep ${next.reps}. ${next.feedback}`);
      }
    },
    []
  );

  const onPoseError = useCallback((error: { message: string }) => {
    setCameraError(`Pose detection error: ${error.message}`);
  }, []);

  const poseDetection = usePoseDetection(
    { onResults: onPoseResults, onError: onPoseError },
    RunningMode.LIVE_STREAM,
    "pose_landmarker_lite.task",
    {
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
      delegate: Delegate.GPU,
      fpsMode: 10,
      mirrorMode: "no-mirror",
    }
  );

  useEffect(() => {
    if (device) poseDetection.cameraDeviceChangeHandler(device);
  }, [device, poseDetection.cameraDeviceChangeHandler]);

  const startSession = async () => {
    if (!hasPermission) {
      try {
        const granted = await requestPermission();
        if (!granted) {
          setCameraError("Camera permission is required to start pose tracking.");
          return;
        }
      } catch (error) {
        setCameraError(
          error instanceof Error
            ? error.message
            : "Could not request camera permission."
        );
        return;
      }
    }
    setCameraError("");
    setIsFinished(false);
    setIsRunning(true);
  };

  const askAiCoach = async () => {
    try {
      const token = await getToken();
      if (!token) {
        setAiMessage("Sign in again to request AI coaching.");
        return;
      }
      const angle = analysis.kneeAngle;
      const accepted = manager.handleEvent(
        {
          type: "user_requested_explanation",
          input: {
            exercise: "Squat",
            sessionId,
            currentReps: analysis.reps,
            validReps: analysis.reps,
            formScore: null,
            detectedErrors: [],
            jointAngles: angle === null ? {} : { knee: angle },
            movementState:
              analysis.phase === "bottom"
                ? "BOTTOM"
                : analysis.phase === "descending"
                  ? "DESCENDING"
                  : analysis.phase === "ascending"
                    ? "ASCENDING"
                    : analysis.phase === "standing"
                      ? "STANDING"
                      : "STANDING",
            confidence: poseConfidence,
          },
        },
        token
      );
      if (!accepted) setAiMessage("Start tracking a visible squat first.");
    } catch (error) {
      setAiMessage(
        error instanceof Error ? error.message : "Could not contact AI Coach."
      );
    }
  };

  const finishSession = async () => {
    setIsRunning(false);
    setIsFinished(true);
    Speech.stop();
    if (analysis.reps > 0) {
      setAiMessage(
        `Session complete: ${analysis.reps} full-range reps in ${formatDuration(elapsedSeconds)}.`
      );
    } else {
      setAiMessage("Session ended. No full-range reps were counted.");
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="light-content" backgroundColor="#020617" />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={26} color="white" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Live Squat Coach</Text>
        <TouchableOpacity
          onPress={() => setVoiceEnabled((enabled) => !enabled)}
          accessibilityLabel={voiceEnabled ? "Mute coach voice" : "Enable coach voice"}
        >
          <Ionicons
            name={voiceEnabled ? "volume-high" : "volume-mute"}
            size={24}
            color="white"
          />
        </TouchableOpacity>
      </View>

      <View style={styles.cameraContainer}>
        {hasPermission && device && !isFinished ? (
          <>
            <Camera
              style={{ flex: 1 }}
              device={device}
              pixelFormat="rgb"
              isActive={isRunning && isFocused}
              frameProcessor={poseDetection.frameProcessor}
              onLayout={poseDetection.cameraViewLayoutChangeHandler}
              onOutputOrientationChanged={
                poseDetection.cameraOrientationChangedHandler
              }
              onError={(error) => setCameraError(error.message)}
            />
            <View pointerEvents="none" style={styles.skeletonOverlay}>
              {SKELETON_CONNECTIONS.map(([startIndex, endIndex]) => {
                const start = skeleton[startIndex];
                const end = skeleton[endIndex];
                if (!start || !end) return null;
                const width = Math.hypot(end.x - start.x, end.y - start.y);
                const angle =
                  (Math.atan2(end.y - start.y, end.x - start.x) * 180) /
                  Math.PI;
                return (
                  <View
                    key={`${startIndex}-${endIndex}`}
                    style={[styles.skeletonLine, {
                      left: (start.x + end.x) / 2 - width / 2,
                      top: (start.y + end.y) / 2 - 2,
                      width,
                      height: 4,
                      transform: [{ rotate: `${angle}deg` }],
                    }]}
                  />
                );
              })}
              {Object.entries(skeleton).map(([index, point]) => (
                <View
                  key={index}
                  style={[styles.skeletonJoint, { left: point.x - 6, top: point.y - 6 }]}
                />
              ))}
            </View>
          </>
        ) : (
          <View style={styles.cameraPlaceholder}>
            {isFinished ? (
              <>
                <Ionicons name="checkmark-circle" size={64} color="#84CC16" />
                <Text style={styles.finishedReps}>
                  {analysis.reps} reps
                </Text>
                <Text style={styles.finishedDuration}>
                  {formatDuration(elapsedSeconds)} session
                </Text>
              </>
            ) : !hasPermission ? (
              <>
                <Ionicons name="camera-outline" size={56} color="#CBD5E1" />
                <Text style={styles.cameraNotice}>
                  Camera access is used only for on-device pose tracking.
                </Text>
                <TouchableOpacity
                  onPress={startSession}
                  style={styles.allowButton}
                >
                  <Text style={styles.buttonText}>Allow camera</Text>
                </TouchableOpacity>
              </>
            ) : !device ? (
              <ActivityIndicator size="large" color="#84CC16" />
            ) : (
              <>
                <Ionicons name="body-outline" size={64} color="#84CC16" />
                <Text style={styles.cameraNotice}>
                  Place your phone to capture your full body from the side, then start.
                </Text>
              </>
            )}
          </View>
        )}

        {!isFinished && (
          <View style={styles.metrics}>
            <View style={styles.metricCard}>
              <Text style={styles.metricLabel}>Reps</Text>
              <Text style={styles.metricValue}>{analysis.reps}</Text>
            </View>
            <View style={[styles.metricCard, styles.metricCardRight]}>
              <Text style={styles.metricLabel}>Knee angle</Text>
              <Text style={styles.metricValue}>
                {analysis.kneeAngle === null ? "--" : `${analysis.kneeAngle}°`}
              </Text>
            </View>
          </View>
        )}
        {cameraError ? (
          <View style={styles.cameraError}>
            <Text style={styles.cameraErrorText}>{cameraError}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.controls}>
        <Text style={styles.feedback}>
          {isFinished ? "Session finished" : analysis.feedback}
        </Text>
        {aiMessage ? (
          <Text style={styles.aiMessage}>{aiMessage}</Text>
        ) : null}
        <Text style={styles.timer}>
          {formatDuration(elapsedSeconds)}
          {aiStatus === "requesting" ? " · AI coach is thinking" : ""}
        </Text>
        <View style={styles.buttonRow}>
          {!isFinished && (
            <TouchableOpacity
              onPress={isRunning ? () => setIsRunning(false) : startSession}
              style={[styles.actionButton, styles.primaryButton]}
              activeOpacity={0.85}
            >
              <Text style={styles.buttonText}>
                {isRunning ? "Pause" : analysis.reps > 0 ? "Resume" : "Start"}
              </Text>
            </TouchableOpacity>
          )}
          {isRunning && (
            <TouchableOpacity
              onPress={askAiCoach}
              disabled={analysis.kneeAngle === null || aiStatus === "requesting"}
              style={[styles.actionButton, styles.secondaryButton]}
              activeOpacity={0.85}
            >
              <Text style={styles.buttonText}>Ask AI Coach</Text>
            </TouchableOpacity>
          )}
          {isRunning && (
            <TouchableOpacity
              onPress={finishSession}
              style={[styles.actionButton, styles.finishButton]}
              activeOpacity={0.85}
            >
              <Text style={styles.buttonText}>Finish</Text>
            </TouchableOpacity>
          )}
          {isFinished && (
            <TouchableOpacity
              onPress={() => router.back()}
              style={[styles.actionButton, styles.primaryButton]}
            >
              <Text style={styles.buttonText}>Done</Text>
            </TouchableOpacity>
          )}
        </View>
        <Text style={styles.disclaimer}>
          Pose detection stays on device. AI requests send only rep, phase, angle, and landmark-confidence data; no images or video.
        </Text>
      </View>
    </SafeAreaView>
  );
}

function formatDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, "0");
  const seconds = (totalSeconds % 60).toString().padStart(2, "0");
  return `${minutes}:${seconds}`;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#020617" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  headerTitle: { color: "#FFFFFF", fontSize: 18, fontWeight: "700" },
  cameraContainer: {
    flex: 1,
    overflow: "hidden",
    marginHorizontal: 16,
    marginTop: 8,
    borderRadius: 24,
    backgroundColor: "#1E293B",
  },
  skeletonOverlay: { ...StyleSheet.absoluteFillObject },
  skeletonLine: {
    position: "absolute",
    borderRadius: 999,
    backgroundColor: "#BEF264",
  },
  skeletonJoint: {
    position: "absolute",
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: "#FFFFFF",
    backgroundColor: "#A3E635",
  },
  cameraPlaceholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  finishedReps: {
    marginTop: 16,
    color: "#FFFFFF",
    fontSize: 30,
    fontWeight: "700",
  },
  finishedDuration: { marginTop: 8, color: "#CBD5E1", fontSize: 16 },
  cameraNotice: {
    marginTop: 16,
    color: "#FFFFFF",
    fontSize: 16,
    textAlign: "center",
  },
  allowButton: {
    marginTop: 20,
    borderRadius: 12,
    backgroundColor: "#2563EB",
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  buttonText: { color: "#FFFFFF", fontWeight: "700" },
  metrics: {
    position: "absolute",
    top: 16,
    left: 16,
    right: 16,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  metricCard: {
    borderRadius: 16,
    backgroundColor: "rgba(0,0,0,0.65)",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  metricCardRight: { alignItems: "flex-end" },
  metricLabel: {
    color: "#CBD5E1",
    fontSize: 12,
    fontWeight: "500",
    textTransform: "uppercase",
  },
  metricValue: { color: "#FFFFFF", fontSize: 30, fontWeight: "700" },
  cameraError: {
    position: "absolute",
    right: 16,
    bottom: 16,
    left: 16,
    borderRadius: 12,
    backgroundColor: "rgba(69,10,10,0.92)",
    padding: 12,
  },
  cameraErrorText: { color: "#FFFFFF", fontSize: 14 },
  controls: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16 },
  feedback: {
    color: "#D9F99D",
    fontSize: 16,
    fontWeight: "600",
    textAlign: "center",
  },
  aiMessage: {
    marginTop: 8,
    color: "#CBD5E1",
    fontSize: 14,
    textAlign: "center",
  },
  timer: {
    marginTop: 4,
    color: "#94A3B8",
    fontSize: 14,
    textAlign: "center",
  },
  buttonRow: { flexDirection: "row", gap: 12, marginTop: 16 },
  actionButton: {
    alignItems: "center",
    borderRadius: 12,
    paddingVertical: 16,
  },
  primaryButton: { flex: 1, backgroundColor: "#2563EB" },
  secondaryButton: { flex: 1, backgroundColor: "#334155" },
  finishButton: { backgroundColor: "#B91C1C", paddingHorizontal: 20 },
  disclaimer: {
    marginTop: 12,
    color: "#64748B",
    fontSize: 12,
    textAlign: "center",
  },
});
