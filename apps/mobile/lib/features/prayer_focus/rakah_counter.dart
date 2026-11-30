import 'dart:math' as math;

enum PrayerPosture { standing, bowing, sitting, prostrating }

typedef Joint = ({double x, double y});

PrayerPosture? classifyPrayerPosture({
  required Joint nose,
  required Joint shoulder,
  required Joint hip,
  required Joint knee,
  required Joint ankle,
}) {
  final torso = _length(shoulder.x - hip.x, shoulder.y - hip.y);
  if (torso < 20) return null;
  final kneeAngle = _angle(hip, knee, ankle);
  final upright = hip.y - shoulder.y > torso * 0.7;
  final horizontal = (hip.y - shoulder.y).abs() < torso * 0.55;
  final headNearKnees = nose.y >= knee.y - torso * 0.55;
  if (kneeAngle > 145 && upright && ankle.y > knee.y) {
    return PrayerPosture.standing;
  }
  if (kneeAngle > 145 && horizontal && ankle.y > knee.y) {
    return PrayerPosture.bowing;
  }
  if (kneeAngle < 145 && horizontal && headNearKnees && nose.y > shoulder.y) {
    return PrayerPosture.prostrating;
  }
  if (kneeAngle < 145 && upright && (hip.y - knee.y).abs() < torso * 0.65) {
    return PrayerPosture.sitting;
  }
  return null;
}

double _length(double x, double y) => math.sqrt(x * x + y * y);

double _angle(Joint first, Joint joint, Joint last) {
  final ax = first.x - joint.x;
  final ay = first.y - joint.y;
  final bx = last.x - joint.x;
  final by = last.y - joint.y;
  final length = _length(ax, ay) * _length(bx, by);
  if (length == 0) return 180;
  return math.acos(((ax * bx + ay * by) / length).clamp(-1.0, 1.0)) *
      180 /
      math.pi;
}

class RakahCounter {
  int _count = 0;
  int get count => _count;
  int _step = 0;
  PrayerPosture? _candidate;
  DateTime? _since;

  void adjust(int change) => _count = (_count + change).clamp(0, 99);

  bool observe(PrayerPosture? posture, DateTime observed) {
    if (posture == null || posture != _candidate) {
      _candidate = posture;
      _since = observed;
      return false;
    }
    if (observed.difference(_since!) < const Duration(milliseconds: 350)) {
      return false;
    }
    switch ((_step, posture)) {
      case (0, PrayerPosture.standing):
      case (1, PrayerPosture.bowing):
      case (2, PrayerPosture.standing):
      case (3, PrayerPosture.prostrating):
      case (4, PrayerPosture.sitting):
      case (5, PrayerPosture.prostrating):
        _step++;
      case (6, PrayerPosture.standing || PrayerPosture.sitting):
        _step = posture == PrayerPosture.standing ? 1 : 0;
        adjust(1);
        return true;
    }
    return false;
  }
}
