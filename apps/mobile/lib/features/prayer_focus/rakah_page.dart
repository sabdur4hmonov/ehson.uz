import 'dart:async';

import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_mlkit_pose_detection/google_mlkit_pose_detection.dart';

import '../../core/i18n.dart';
import 'rakah_counter.dart';

class RakahPage extends StatefulWidget {
  const RakahPage({super.key});

  @override
  State<RakahPage> createState() => _RakahPageState();
}

class _RakahPageState extends State<RakahPage> with WidgetsBindingObserver {
  final counter = RakahCounter();
  CameraController? camera;
  PoseDetector? detector;
  Future<void>? processing;
  int epoch = 0;
  bool busy = false;
  bool failed = false;
  DateTime lastFrame = DateTime.fromMillisecondsSinceEpoch(0);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_stop());
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.hidden ||
        state == AppLifecycleState.detached) {
      unawaited(_stop());
    }
  }

  Future<void> _close() async {
    epoch++;
    final previousCamera = camera;
    final previousDetector = detector;
    if (previousCamera == null || previousDetector == null) return;
    camera = null;
    detector = null;
    try {
      if (previousCamera.value.isStreamingImages) {
        await previousCamera.stopImageStream();
      }
    } finally {
      try {
        await processing;
        await previousCamera.dispose();
      } finally {
        await previousDetector.close();
      }
    }
  }

  Future<void> _stop() async {
    try {
      await _close();
    } catch (_) {
      if (mounted) setState(() => failed = true);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _start() async {
    if (busy || camera != null) return;
    final request = ++epoch;
    setState(() {
      busy = true;
      failed = false;
    });
    CameraController? pending;
    try {
      final cameras = await availableCameras();
      final source = cameras.firstWhere(
        (item) => item.lensDirection == CameraLensDirection.back,
        orElse: () => cameras.first,
      );
      pending = CameraController(
        source,
        ResolutionPreset.medium,
        enableAudio: false,
        imageFormatGroup: ImageFormatGroup.nv21,
      );
      await pending.initialize();
      if (!mounted || epoch != request) return;
      final model = PoseDetector(
        options: PoseDetectorOptions(
          model: PoseDetectionModel.base,
          mode: PoseDetectionMode.stream,
        ),
      );
      camera = pending;
      detector = model;
      pending = null;
      await camera!.startImageStream((image) => _takeFrame(image, request));
    } catch (_) {
      if (mounted && epoch == request) setState(() => failed = true);
      if (epoch == request) await _stop();
    } finally {
      try {
        await pending?.dispose();
      } catch (_) {
        /* A withdrawn camera can already be closed. */
      }
      if (mounted) setState(() => busy = false);
    }
  }

  void _takeFrame(CameraImage frame, int request) {
    final lifecycle = WidgetsBinding.instance.lifecycleState;
    final activeCamera = camera;
    final activeDetector = detector;
    if (epoch != request ||
        activeCamera == null ||
        activeDetector == null ||
        processing != null ||
        lifecycle != AppLifecycleState.resumed) {
      return;
    }
    final now = DateTime.now();
    if (now.difference(lastFrame) < const Duration(milliseconds: 160)) return;
    lastFrame = now;
    processing = _infer(
      activeCamera,
      activeDetector,
      frame,
      now,
      request,
    ).whenComplete(() => processing = null);
  }

  Future<void> _infer(
    CameraController source,
    PoseDetector model,
    CameraImage frame,
    DateTime observed,
    int request,
  ) async {
    try {
      final image = _inputImage(source, frame);
      if (image == null) {
        if (mounted && request == epoch && !failed) {
          setState(() => failed = true);
        }
        return;
      }
      final poses = await model.processImage(image);
      if (!mounted || request != epoch) return;
      final posture = poses.length == 1 ? _posture(poses.single) : null;
      if (counter.observe(posture, observed)) setState(() {});
    } catch (_) {
      if (mounted && request == epoch && !failed) setState(() => failed = true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final copy = Copy.of(context);
    final controller = camera;
    final android = !kIsWeb && defaultTargetPlatform == TargetPlatform.android;
    return Scaffold(
      appBar: AppBar(title: Text(copy['rakahTitle'])),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Center(
            child: Text(
              '${counter.count}',
              style: Theme.of(context).textTheme.displayLarge,
            ),
          ),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              IconButton(
                onPressed: () => setState(() => counter.adjust(-1)),
                icon: const Icon(Icons.remove),
                tooltip: copy['qazoRemove'],
              ),
              IconButton(
                onPressed: () => setState(() => counter.adjust(1)),
                icon: const Icon(Icons.add),
                tooltip: copy['rakahAdd'],
              ),
            ],
          ),
          if (android) ...[
            Text(copy['rakahPrivacy']),
            Text(copy['rakahPosition']),
            const SizedBox(height: 8),
            if (controller != null && controller.value.isInitialized)
              CameraPreview(controller),
            OutlinedButton(
              onPressed: busy
                  ? null
                  : controller == null
                  ? _start
                  : _stop,
              child: Text(
                copy[controller == null ? 'rakahStart' : 'rakahStop'],
              ),
            ),
          ],
          if (failed) Text(copy['rakahCameraUnavailable']),
        ],
      ),
    );
  }
}

InputImage? _inputImage(CameraController source, CameraImage frame) {
  if (frame.planes.length != 1 ||
      InputImageFormatValue.fromRawValue(frame.format.raw) !=
          InputImageFormat.nv21) {
    return null;
  }
  final degrees = switch (source.value.deviceOrientation) {
    DeviceOrientation.portraitUp => 0,
    DeviceOrientation.landscapeLeft => 90,
    DeviceOrientation.portraitDown => 180,
    DeviceOrientation.landscapeRight => 270,
  };
  final angle = source.description.sensorOrientation;
  final compensation =
      source.description.lensDirection == CameraLensDirection.front
      ? (angle + degrees) % 360
      : (angle - degrees + 360) % 360;
  final rotation = InputImageRotationValue.fromRawValue(compensation);
  if (rotation == null) return null;
  final plane = frame.planes.single;
  return InputImage.fromBytes(
    bytes: plane.bytes,
    metadata: InputImageMetadata(
      size: Size(frame.width.toDouble(), frame.height.toDouble()),
      rotation: rotation,
      format: InputImageFormat.nv21,
      bytesPerRow: plane.bytesPerRow,
    ),
  );
}

PrayerPosture? _posture(Pose pose) {
  final landmarks = pose.landmarks;
  final nose = landmarks[PoseLandmarkType.nose];
  if (nose == null || nose.likelihood < 0.6) return null;
  final left = [
    PoseLandmarkType.leftShoulder,
    PoseLandmarkType.leftHip,
    PoseLandmarkType.leftKnee,
    PoseLandmarkType.leftAnkle,
  ];
  final right = [
    PoseLandmarkType.rightShoulder,
    PoseLandmarkType.rightHip,
    PoseLandmarkType.rightKnee,
    PoseLandmarkType.rightAnkle,
  ];
  for (final side in [left, right]) {
    final joints = side.map((part) => landmarks[part]).toList();
    if (joints.any((joint) => joint == null || joint.likelihood < 0.6)) {
      continue;
    }
    final [shoulder, hip, knee, ankle] = joints
        .cast<PoseLandmark>()
        .map(_joint)
        .toList();
    final posture = classifyPrayerPosture(
      nose: _joint(nose),
      shoulder: shoulder,
      hip: hip,
      knee: knee,
      ankle: ankle,
    );
    if (posture != null) return posture;
  }
  return null;
}

Joint _joint(PoseLandmark landmark) => (x: landmark.x, y: landmark.y);
