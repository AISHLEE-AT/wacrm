import 'dart:convert';
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/env.dart';
import '../../../core/math_format.dart';
import '../../../core/offline_cache_service.dart';
import '../../teacho/widgets/edu_youtube_player_sheet.dart';
import '../widgets/testo_cbt_modals.dart';

class TestoScreen extends StatefulWidget {
  const TestoScreen({super.key});

  @override
  State<TestoScreen> createState() => _TestoScreenState();
}

class _TestoScreenState extends State<TestoScreen> with WidgetsBindingObserver {
  // 'hub' | 'exam' | 'result'
  String viewMode = 'hub';

  // Selected Profile & Course-Wise 365x8 CBT Schedule State
  String _activeLearnerKey = 'primary';
  List<Map<String, dynamic>> _familyLearners = [];
  String _cbtTrack = 'class_10';
  String _cbtBoard = 'TNSB';
  int _cbtDay = 1;
  int _unlockedDay = 1;
  bool _dayLocked = false;
  int _requiredHours = 6;
  int _dayCompletedHours = 0;
  List<Map<String, dynamic>> _daysWindow = [];
  bool _boardLocked = false;
  List<Map<String, dynamic>> _supportedBoards = [];
  List<Map<String, dynamic>> _termOptions = [];
  bool _loadingSchedule = true;
  List<Map<String, dynamic>> _cbtScheduleSlots = [];
  List<Map<String, dynamic>> _cbtCatalog = [];
  Map<String, dynamic> _cbtPattern = {};
  Map<String, dynamic>? _integritySummary;
  List<Map<String, dynamic>> _separateSeries = [];
  List<Map<String, dynamic>> _courseResources = [];
  List<Map<String, dynamic>> _courseHistory = [];
  List<Map<String, dynamic>> _leaderboard = [];
  Map<String, dynamic> _sundayMegaTest = {};
  bool _isOfflineCached = false;
  Map<String, dynamic> _historySummary = {'attempts': 0, 'avg_accuracy': 0};

  // Server-Authoritative Secure CBT Session State
  String _secureSessionToken = '';
  Map<String, dynamic>? _secureExamMeta;
  bool _isStrictSecureCbt = false;
  bool _cbtTamilLang = false;
  int _violationCount = 0;
  int _maxViolations = 3;
  bool _isSubmittingSecure = false;
  String _scratchText = '';
  Map<String, dynamic>? _secureResultPayload;

  // Exam State
  dynamic activeTest;
  List<dynamic> questions = [];
  int currentIdx = 0;
  Map<int, String> answers = {};
  Map<int, String> qStatus = {}; // 'NOT_VISITED' | 'NOT_ANSWERED' | 'ANSWERED' | 'REVIEW' | 'ANSWERED_REVIEW'
  final Map<int, int> _qTimesMs = {};
  final Map<int, bool> _changedFlags = {};
  int _qEnteredAtMs = 0;
  int timeLeft = 30 * 60;
  Timer? examTimer;
  int score = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _initProfileAndLoadTesto();
  }

  Future<void> _initProfileAndLoadTesto() async {
    final prefs = await SharedPreferences.getInstance();
    final jumpDay = prefs.getInt('supro_testo_jump_day');
    if (jumpDay != null && jumpDay > 0) {
      await prefs.remove('supro_testo_jump_day');
    }
    if (!mounted) return;
    setState(() {
      _activeLearnerKey = prefs.getString('supro_active_learner_key') ?? 'primary';
      _cbtTrack = prefs.getString('supro_edu_track') ?? 'class_10';
      _cbtBoard = prefs.getString('supro_edu_board') ?? 'TNSB';
      if (jumpDay != null && jumpDay > 0) _cbtDay = jumpDay;
      _cbtTamilLang = prefs.getString('supro_lang') == 'ta';
    });
    await _loadCourseCbtSchedule(syncFromProfile: jumpDay == null || jumpDay <= 0);
  }

  Future<void> _openExternalUrl(String rawUrl) async {
    final uri = Uri.tryParse(rawUrl.trim());
    if (uri != null) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (viewMode == 'exam' &&
        _isStrictSecureCbt &&
        (state == AppLifecycleState.paused || state == AppLifecycleState.inactive)) {
      _reportMobileProctorViolation('app_backgrounded', state.name);
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    examTimer?.cancel();
    super.dispose();
  }

  String get _apiBase => AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';

  Future<void> _loadCourseCbtSchedule({bool syncFromProfile = false, bool trackJustChanged = false}) async {
    setState(() => _loadingSchedule = true);
    try {
      final prefs = await SharedPreferences.getInstance();
      final phone = (prefs.getString('user_phone') ?? '').replaceAll(RegExp(r'\D'), '');
      final queryParams = <String, String>{};
      if (!syncFromProfile || phone.length < 10) {
        queryParams['track'] = _cbtTrack;
        if (!trackJustChanged) queryParams['board'] = _cbtBoard;
        queryParams['day'] = '$_cbtDay';
      }
      if (phone.length >= 10) {
        queryParams['phone'] = phone;
        queryParams['learnerKey'] = _activeLearnerKey;
      }
      final uri = Uri.parse('$_apiBase/api/testo/schedule').replace(queryParameters: queryParams);
      final res = await http.get(uri).timeout(const Duration(seconds: 7));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        final learners = ((data['family_learners'] as List?) ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        final actKey = (data['active_learner_key'] ?? _activeLearnerKey).toString();
        final actLearner = learners
            .cast<Map<String, dynamic>?>()
            .firstWhere((l) => l?['learner_key']?.toString() == actKey, orElse: () => learners.isNotEmpty ? learners.first : null);
        final resolvedTrack = data['track']?['key']?.toString() ?? _cbtTrack;
        final supBoards = ((data['supported_boards'] as List?) ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        final isLocked = data['board_locked'] == true || (supBoards.isNotEmpty && supBoards.length <= 1);
        final recBoard = (data['recommended_board'] ?? supBoards.firstOrNull?['id'] ?? data['board'] ?? _cbtBoard).toString();
        final resolvedBoard = isLocked ? recBoard : (data['board']?.toString() ?? _cbtBoard);
        final resolvedDay = int.tryParse('${data['day_number'] ?? _cbtDay}') ?? _cbtDay;
        final unlockDay = int.tryParse('${data['unlocked_day'] ?? actLearner?['unlocked_day'] ?? resolvedDay}') ?? resolvedDay;
        final isDayLocked = data['day_locked'] == true;
        final reqHours = int.tryParse('${data['required_hours'] ?? 6}') ?? 6;
        final daysWin = ((data['days_window'] as List?) ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        final termOpts = ((data['term_options'] as List?) ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        final slots = ((data['slots'] as List?) ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList();
        final doneHours = int.tryParse('${data['day_completed_hours'] ?? slots.where((s) => s['attempt'] != null).length}') ?? 0;

        await prefs.setString('supro_edu_track', resolvedTrack);
        await prefs.setString('supro_edu_board', resolvedBoard);
        await prefs.setString('supro_active_learner_key', actKey);
        await prefs.setInt('supro_unlocked_day', unlockDay);
        await OfflineCacheService.set('testo_sched_${resolvedTrack}_d$resolvedDay', data, ttlSeconds: 86400);

        if (!mounted) return;
        setState(() {
          _isOfflineCached = false;
          _activeLearnerKey = actKey;
          _familyLearners = learners;
          _cbtTrack = resolvedTrack;
          _cbtBoard = resolvedBoard;
          _boardLocked = isLocked;
          _supportedBoards = supBoards;
          _termOptions = termOpts;
          _cbtDay = resolvedDay;
          _unlockedDay = unlockDay;
          _dayLocked = isDayLocked;
          _requiredHours = reqHours;
          _daysWindow = daysWin;
          _dayCompletedHours = doneHours;
          _cbtPattern = (data['pattern'] as Map?)?.cast<String, dynamic>() ?? {};
          _cbtScheduleSlots = slots;
          _integritySummary = data['integrity_summary'] is Map
              ? Map<String, dynamic>.from(data['integrity_summary'] as Map)
              : null;
          _separateSeries = ((data['separate_series'] as List?) ?? [])
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();
          _courseResources = ((data['course_resources'] as List?) ?? [])
              .map((e) => Map<String, dynamic>.from(e as Map))
              .toList();
          if (data['catalog'] is List) {
            _cbtCatalog = (data['catalog'] as List)
                .map((e) => Map<String, dynamic>.from(e as Map))
                .toList();
          }
          _loadingSchedule = false;
        });
        await _loadCourseHistory(phone, resolvedTrack, actKey);
        await _loadCohortLeaderboard(phone, resolvedTrack);
        return;
      }
    } catch (_) {
      final cached = await OfflineCacheService.get('testo_sched_${_cbtTrack}_d$_cbtDay', ignoreExpiration: true);
      if (cached is Map && mounted) {
        final data = Map<String, dynamic>.from(cached);
        final slots = ((data['slots'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
        setState(() {
          _isOfflineCached = true;
          _cbtScheduleSlots = slots;
          _cbtPattern = (data['pattern'] as Map?)?.cast<String, dynamic>() ?? _cbtPattern;
          _loadingSchedule = false;
        });
        return;
      }
    }
    if (mounted) setState(() => _loadingSchedule = false);
  }

  Future<void> _loadCohortLeaderboard(String phone, String track) async {
    try {
      final res = await http
          .get(Uri.parse('$_apiBase/api/testo/leaderboard?track=${Uri.encodeComponent(track)}&phone=${Uri.encodeComponent(phone)}'))
          .timeout(const Duration(seconds: 6));
      if (res.statusCode == 200 && mounted) {
        final d = jsonDecode(res.body) as Map<String, dynamic>;
        setState(() {
          _leaderboard = ((d['leaders'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
          _sundayMegaTest = (d['sunday_mega_test'] is Map) ? Map<String, dynamic>.from(d['sunday_mega_test'] as Map) : {};
        });
      }
    } catch (_) {}
  }

  Future<void> _openSubmittedReview(String sessionToken) async {
    if (sessionToken.isEmpty) return;
    final messenger = ScaffoldMessenger.of(context);
    try {
      final res = await http
          .get(Uri.parse('$_apiBase/api/testo/cbt/review/${Uri.encodeComponent(sessionToken)}'))
          .timeout(const Duration(seconds: 8));
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode != 200 || data['success'] != true) {
        throw Exception(data['error'] ?? 'Unable to load review');
      }
      final summary = (data['score_summary'] as Map?)?.cast<String, dynamic>() ?? {};
      final revList = (data['review'] as List?) ?? [];
      if (!mounted) return;
      setState(() {
        _secureSessionToken = '';
        _secureExamMeta = (data['exam'] as Map?)?.cast<String, dynamic>();
        _secureResultPayload = data;
        score = (num.tryParse('${summary['correct_count'] ?? 0}') ?? 0).toInt();
        questions = revList;
        viewMode = 'result';
      });
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text('Review unavailable: $e')));
    }
  }

  Future<void> _loadCourseHistory(String phone, String track, String learnerKey) async {
    if (phone.length < 10) {
      if (mounted) setState(() { _courseHistory = []; _historySummary = {'attempts': 0, 'avg_accuracy': 0}; });
      return;
    }
    try {
      final uri = Uri.parse('$_apiBase/api/testo/history').replace(queryParameters: {
        'phone': phone,
        'track': track,
        'learnerKey': learnerKey,
        'limit': '8',
      });
      final res = await http.get(uri).timeout(const Duration(seconds: 6));
      if (res.statusCode == 200 && mounted) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        setState(() {
          _courseHistory = ((data['history'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
          _historySummary = (data['summary'] as Map?)?.cast<String, dynamic>() ?? {'attempts': _courseHistory.length, 'avg_accuracy': 0};
        });
      }
    } catch (_) {}
  }

  Future<void> _switchProfileLearner(String learnerKey) async {
    final prefs = await SharedPreferences.getInstance();
    final phone = (prefs.getString('user_phone') ?? '').replaceAll(RegExp(r'\D'), '');
    if (phone.length < 10) return;
    setState(() => _activeLearnerKey = learnerKey);
    try {
      await http
          .post(
            Uri.parse('$_apiBase/api/edu/family-learners/switch'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'phone': phone, 'learner_key': learnerKey}),
          )
          .timeout(const Duration(seconds: 6));
    } catch (_) {}
    await _loadCourseCbtSchedule(syncFromProfile: true);
  }

  Future<void> _saveSelectedCourseDefault() async {
    final messenger = ScaffoldMessenger.of(context);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('supro_edu_track', _cbtTrack);
    await prefs.setString('supro_edu_board', _cbtBoard);
    final phone = (prefs.getString('user_phone') ?? '').replaceAll(RegExp(r'\D'), '');
    if (phone.length < 10) {
      messenger.showSnackBar(const SnackBar(content: Text('Saved course selection on this device.')));
      return;
    }
    try {
      if (_activeLearnerKey == 'primary') {
        await http.post(
          Uri.parse('$_apiBase/api/360/exam/enroll'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode({'phone': phone, 'track': _cbtTrack, 'board': _cbtBoard}),
        );
      } else {
        await http.post(
          Uri.parse('$_apiBase/api/edu/family-learners'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode({
            'phone': phone,
            'learner_key': _activeLearnerKey,
            'track_key': _cbtTrack,
            'school_board': _cbtBoard,
            'set_active': true,
          }),
        );
      }
      messenger.showSnackBar(SnackBar(content: Text('✅ Saved ${_cbtTrack.toUpperCase()} ($_cbtBoard) as profile default!')));
      await _loadCourseCbtSchedule(syncFromProfile: true);
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text('Could not save default: $e')));
    }
  }

  Future<void> _launchSecureServerCbt(int day, int hour, String subject, {String seriesItemId = ''}) async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      final prefs = await SharedPreferences.getInstance();
      final phone = prefs.getString('user_phone') ?? '';
      final name = prefs.getString('user_name') ?? 'AISOLOGY Scholar';
      final res = await http
          .post(
            Uri.parse('$_apiBase/api/testo/cbt/start'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'phone': phone,
              'learnerKey': _activeLearnerKey,
              'userName': name,
              'track': _cbtTrack,
              'board': _cbtBoard,
              if (seriesItemId.isNotEmpty)
                'seriesItemId': seriesItemId
              else ...{
                'dayNumber': day,
                'hourNumber': hour,
                'subject': subject,
              },
            }),
          )
          .timeout(const Duration(seconds: 10));

      final payload = jsonDecode(res.body) as Map<String, dynamic>;
      if (res.statusCode != 200 || payload['success'] == false) {
        if (res.statusCode == 403 && payload['code'] == 'DAY_LOCKED') {
          final uDay = int.tryParse('${payload['unlocked_day'] ?? _unlockedDay}') ?? _unlockedDay;
          if (mounted) {
            messenger.showSnackBar(
              SnackBar(
                backgroundColor: const Color(0xFFD97706),
                content: Text('🔒 ${payload['error'] ?? 'Day locked! Complete Day $uDay first (unlocks next immediately on completion, even same day).'}'),
              ),
            );
          }
          return;
        }
        throw Exception(payload['error']?.toString() ?? 'Server CBT start returned ${res.statusCode}');
      }
      final examMeta = Map<String, dynamic>.from(payload['exam'] as Map);
      final qList = ((payload['questions'] as List?) ?? [])
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList();
      if (!mounted || qList.isEmpty) return;

      final agreed = await TestoCbtDeclarationSheet.show(
        context,
        examMeta: examMeta,
        onWatchPreExamVideo: (examMeta['youtube_url'] ?? '').toString().trim().isNotEmpty
            ? () {
                EduYoutubePlayerSheet.show(
                  context,
                  videoUrlOrId: examMeta['youtube_url'].toString(),
                  title: (examMeta['exam_title'] ?? 'Exam Briefing').toString(),
                  subject: subject,
                  hourNumber: hour,
                  dayNumber: day,
                );
              }
            : null,
      );
      if (!agreed || !mounted) return;

      final initialStatus = <int, String>{};
      for (int i = 0; i < qList.length; i++) {
        initialStatus[i] = i == 0 ? 'NOT_ANSWERED' : 'NOT_VISITED';
      }

      final secMap = (examMeta['security'] as Map?)?.cast<String, dynamic>() ?? const {};
      final isStrict = examMeta['strict_cbt'] == true;
      final trackTabs = isStrict && (secMap['track_tab_switches'] ?? examMeta['track_tab_switches'] ?? true) != false;
      final enforceProctoring = isStrict && trackTabs;

      setState(() {
        _secureSessionToken = payload['session_token']?.toString() ?? '';
        _secureExamMeta = examMeta;
        _isStrictSecureCbt = enforceProctoring;
        _violationCount = 0;
        _maxViolations = enforceProctoring ? (int.tryParse('${examMeta['max_violations'] ?? 3}') ?? 3) : 0;
        _isSubmittingSecure = false;
        _secureResultPayload = null;
        activeTest = {'displayTitle': examMeta['exam_title'], 'subject': subject};
        questions = qList;
        currentIdx = 0;
        answers = {};
        _qTimesMs.clear();
        _changedFlags.clear();
        _qEnteredAtMs = DateTime.now().millisecondsSinceEpoch;
        qStatus = initialStatus;
        timeLeft = int.tryParse('${examMeta['duration_seconds'] ?? 1200}') ?? 1200;
        viewMode = 'exam';
      });

      examTimer?.cancel();
      examTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
        if (timeLeft <= 1) {
          timer.cancel();
          _submitSecureExam(reason: 'timeout_auto_submit');
        } else if (mounted) {
          setState(() => timeLeft--);
        }
      });
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text('Could not start CBT: $e')));
    }
  }

  Future<void> _reportMobileProctorViolation(String type, String detail) async {
    if (_secureSessionToken.isEmpty || _isSubmittingSecure) return;
    setState(() => _violationCount++);
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: const Color(0xFFE11D48),
          content: Text('🚨 Proctoring Violation $_violationCount/$_maxViolations logged ($type)!'),
        ),
      );
    }
    try {
      final res = await http
          .post(
            Uri.parse('$_apiBase/api/testo/cbt/violation'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'session_token': _secureSessionToken,
              'violation_type': type,
              'detail': detail,
            }),
          )
          .timeout(const Duration(seconds: 5));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        if (data['should_auto_submit'] == true || _violationCount >= _maxViolations) {
          await _submitSecureExam(reason: 'violation_auto_submit');
          return;
        }
      }
    } catch (_) {}
    if (_violationCount >= _maxViolations) {
      await _submitSecureExam(reason: 'violation_auto_submit');
    }
  }

  Map<String, dynamic> _buildResponsesPayload() {
    final out = <String, dynamic>{};
    for (int i = 0; i < questions.length; i++) {
      out['$i'] = {
        'answer': answers[i] ?? '',
        'status': qStatus[i] ?? 'NOT_VISITED',
        'time_ms': _qTimesMs[i] ?? 12000,
        'changed': _changedFlags[i] ?? false,
      };
    }
    return out;
  }

  Future<void> _submitSecureExam({String reason = 'user_submit'}) async {
    if (_isSubmittingSecure) return;
    _isSubmittingSecure = true;
    _recordCurrentQuestionTime();
    examTimer?.cancel();

    try {
      final res = await http
          .post(
            Uri.parse('$_apiBase/api/testo/cbt/submit'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'session_token': _secureSessionToken,
              'responses': _buildResponsesPayload(),
              'reason': reason,
            }),
          )
          .timeout(const Duration(seconds: 12));
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      final summary = (data['score_summary'] as Map?)?.cast<String, dynamic>() ?? {};
      final revList = (data['review'] as List?) ?? [];

      if (mounted) {
        setState(() {
          _secureResultPayload = data;
          score = (num.tryParse('${summary['correct_count'] ?? 0}') ?? 0).toInt();
          questions = revList;
          viewMode = 'result';
        });
        await _loadCourseCbtSchedule(syncFromProfile: false);
      }
    } catch (e) {
      _isSubmittingSecure = false;
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Submit failed: $e')));
      }
    }
  }

  void _recordCurrentQuestionTime() {
    final now = DateTime.now().millisecondsSinceEpoch;
    if (_qEnteredAtMs > 0) {
      _qTimesMs[currentIdx] = (_qTimesMs[currentIdx] ?? 0) + (now - _qEnteredAtMs).clamp(200, 600000);
    }
    _qEnteredAtMs = now;
  }

  void _submitExam() async {
    await _submitSecureExam(reason: 'user_submit');
  }

  String _formatTime(int secs) {
    int m = secs ~/ 60;
    int s = secs % 60;
    return '${m.toString().padLeft(2, '0')}:${s.toString().padLeft(2, '0')}';
  }

  // --- CBT EXAM UI ---
  Widget _buildExamScreen() {
    final currentQ = questions[currentIdx];
    final isSecure = _secureSessionToken.isNotEmpty;
    final enforceLock = isSecure && _isStrictSecureCbt;
    final optionKeys = <String>[];
    final optionLabels = <String>[];

    if (isSecure) {
      final rawOpts = (_cbtTamilLang && currentQ['options_ta'] is Map)
          ? (currentQ['options_ta'] as Map)
          : (currentQ['options'] is Map ? currentQ['options'] as Map : {});
      for (final k in ['A', 'B', 'C', 'D']) {
        if (rawOpts[k] != null && rawOpts[k].toString().trim().isNotEmpty) {
          optionKeys.add(k);
          optionLabels.add(rawOpts[k].toString());
        }
      }
    } else if (currentQ['options'] is List) {
      for (final e in (currentQ['options'] as List)) {
        optionKeys.add(e.toString());
        optionLabels.add(e.toString());
      }
    } else if (currentQ['options'] is Map) {
      (currentQ['options'] as Map).forEach((k, v) {
        optionKeys.add(k.toString());
        optionLabels.add('$k) $v');
      });
    }

    final rawQuestionText = isSecure
        ? ((_cbtTamilLang && (currentQ['question_ta'] ?? '').toString().isNotEmpty)
            ? currentQ['question_ta'].toString()
            : (currentQ['question_en'] ?? 'Question').toString())
        : (currentQ['question'] ?? currentQ['question_text'] ?? 'No question text').toString();
    final questionText = formatReadableMath(rawQuestionText);

    return PopScope(
      canPop: !enforceLock,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && enforceLock) {
          _reportMobileProctorViolation('back_navigation_blocked', 'Attempted exit');
        }
      },
      child: Scaffold(
        backgroundColor: const Color(0xFF0A0F1E),
        appBar: AppBar(
          backgroundColor: const Color(0xFF1E293B),
          leading: IconButton(
            icon: const Icon(LucideIcons.arrowLeft, color: Colors.white),
            onPressed: () {
              showDialog(
                context: context,
                builder: (ctx) => AlertDialog(
                  backgroundColor: const Color(0xFF1E293B),
                  title: const Text('Exit Exam?', style: TextStyle(color: Colors.white)),
                  content: const Text('Your current progress will be lost.', style: TextStyle(color: Color(0xFF94A3B8))),
                  actions: [
                    TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel', style: TextStyle(color: Colors.white70))),
                    TextButton(
                      onPressed: () {
                        Navigator.pop(ctx);
                        examTimer?.cancel();
                        setState(() => viewMode = 'hub');
                      },
                      child: const Text('Exit', style: TextStyle(color: Colors.redAccent)),
                    ),
                  ],
                ),
              );
            },
          ),
          title: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(activeTest?['displayTitle'] ?? 'Mock Exam', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.bold, color: Colors.white)),
              Text(
                enforceLock
                    ? 'Q ${currentIdx + 1}/${questions.length} · 🛡️ Viol $_violationCount/$_maxViolations'
                    : (isSecure
                        ? 'Q ${currentIdx + 1}/${questions.length} · 🔓 Open Practice'
                        : 'Q ${currentIdx + 1} of ${questions.length}'),
                style: TextStyle(fontSize: 10.5, color: _violationCount > 0 ? const Color(0xFFFDA4AF) : (enforceLock ? const Color(0xFF10B981) : const Color(0xFF38BDF8))),
              ),
            ],
          ),
          actions: [
            if (isSecure)
              IconButton(
                tooltip: 'EN / தமிழ்',
                icon: Text(_cbtTamilLang ? 'EN' : 'த', style: const TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.w900, fontSize: 13)),
                onPressed: () => setState(() => _cbtTamilLang = !_cbtTamilLang),
              ),
            if (isSecure)
              IconButton(
                tooltip: 'Tools & Rough Pad',
                icon: const Icon(LucideIcons.calculator, color: Color(0xFFFBBF24), size: 19),
                onPressed: () => TestoToolsModalSheet.show(
                  context,
                  allowCalculator: _secureExamMeta?['allow_calculator'] == true,
                  initialScratch: _scratchText,
                  onScratchChanged: (v) => _scratchText = v,
                ),
              ),
            Container(
              margin: const EdgeInsets.symmetric(vertical: 10, horizontal: 6),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              decoration: BoxDecoration(
                color: const Color(0xFF0A0F1E),
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: timeLeft < 300 ? Colors.redAccent : const Color(0xFF8B5CF6)),
              ),
              child: Row(
                children: [
                  Icon(LucideIcons.clock, size: 13, color: timeLeft < 300 ? Colors.redAccent : const Color(0xFF8B5CF6)),
                  const SizedBox(width: 4),
                  Text(_formatTime(timeLeft), style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12, color: timeLeft < 300 ? Colors.redAccent : Colors.white)),
                ],
              ),
            ),
            IconButton(
              icon: const Icon(LucideIcons.layoutGrid, color: Colors.white),
              onPressed: () => _openPaletteSheet(),
            ),
          ],
        ),
        body: Padding(
          padding: const EdgeInsets.all(16.0),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Question Prompt Card
              Card(
                color: const Color(0xFF1E293B),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
                child: Padding(
                  padding: const EdgeInsets.all(16.0),
                  child: Text(
                    questionText,
                    style: const TextStyle(color: Colors.white, fontSize: 15.5, height: 1.45, fontWeight: FontWeight.w600),
                  ),
                ),
              ),
              const SizedBox(height: 14),

              // Options List
              Expanded(
                child: ListView.builder(
                  itemCount: optionKeys.length,
                  itemBuilder: (context, idx) {
                    final optKey = optionKeys[idx];
                    final optLabel = optionLabels[idx];
                    final isSelected = answers[currentIdx] == optKey;

                    return Card(
                      color: isSelected ? const Color(0xFF10B981).withValues(alpha: 0.16) : const Color(0xFF1E293B),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                        side: BorderSide(color: isSelected ? const Color(0xFF10B981) : const Color(0xFF334155)),
                      ),
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        onTap: () {
                          setState(() {
                            if (answers[currentIdx] != null && answers[currentIdx] != optKey) {
                              _changedFlags[currentIdx] = true;
                            }
                            answers[currentIdx] = optKey;
                            final curSt = qStatus[currentIdx];
                            qStatus[currentIdx] = (curSt == 'REVIEW' || curSt == 'ANSWERED_REVIEW') ? 'ANSWERED_REVIEW' : 'ANSWERED';
                          });
                        },
                        leading: CircleAvatar(
                          radius: 14,
                          backgroundColor: isSelected ? const Color(0xFF10B981) : const Color(0xFF334155),
                          child: Text(
                            isSecure ? optKey : String.fromCharCode(65 + idx),
                            style: TextStyle(color: isSelected ? Colors.black : Colors.white70, fontSize: 12, fontWeight: FontWeight.bold),
                          ),
                        ),
                        title: Text(formatReadableMath(optLabel), style: TextStyle(color: isSelected ? Colors.white : const Color(0xFFE2E8F0), fontSize: 14)),
                        trailing: isSelected ? const Icon(LucideIcons.checkCircle2, color: Color(0xFF10B981)) : null,
                      ),
                    );
                  },
                ),
              ),

              // Bottom Exam Bar
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  OutlinedButton.icon(
                    onPressed: () {
                      setState(() {
                        qStatus[currentIdx] = answers[currentIdx]?.isNotEmpty == true ? 'ANSWERED_REVIEW' : 'REVIEW';
                        if (currentIdx < questions.length - 1) {
                          _recordCurrentQuestionTime();
                          currentIdx++;
                        }
                      });
                    },
                    icon: const Icon(LucideIcons.flag, size: 14, color: Color(0xFFA855F7)),
                    label: const Text('Review', style: TextStyle(color: Color(0xFFA855F7), fontSize: 12)),
                    style: OutlinedButton.styleFrom(side: const BorderSide(color: Color(0xFFA855F7))),
                  ),
                  TextButton(
                    onPressed: () {
                      setState(() {
                        answers.remove(currentIdx);
                        qStatus[currentIdx] = 'NOT_ANSWERED';
                      });
                    },
                    child: const Text('Clear', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 12)),
                  ),
                  if (currentIdx > 0)
                    IconButton(
                      icon: const Icon(LucideIcons.chevronLeft, color: Colors.white),
                      onPressed: () {
                        _recordCurrentQuestionTime();
                        setState(() => currentIdx--);
                      },
                    ),
                  ElevatedButton(
                    onPressed: () {
                      if (currentIdx < questions.length - 1) {
                        _recordCurrentQuestionTime();
                        setState(() => currentIdx++);
                      } else {
                        _showSubmitConfirm();
                      }
                    },
                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981)),
                    child: Text(
                      currentIdx < questions.length - 1 ? 'Save & Next' : 'Finish',
                      style: const TextStyle(color: Colors.black, fontWeight: FontWeight.w900),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _openPaletteSheet() {
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF0F172A),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Question Palette', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 18)),
            const SizedBox(height: 16),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: List.generate(questions.length, (idx) {
                final st = qStatus[idx] ?? 'NOT_VISITED';
                Color bg = const Color(0xFF334155);
                if (st == 'ANSWERED') bg = const Color(0xFF10B981);
                if (st == 'NOT_ANSWERED') bg = const Color(0xFFEF4444);
                if (st == 'REVIEW' || st == 'ANSWERED_REVIEW') bg = const Color(0xFFA855F7);

                return InkWell(
                  onTap: () {
                    Navigator.pop(ctx);
                    setState(() => currentIdx = idx);
                  },
                  child: Stack(
                    children: [
                      Container(
                        width: 40,
                        height: 40,
                        decoration: BoxDecoration(
                          color: bg,
                          borderRadius: BorderRadius.circular(8),
                          border: currentIdx == idx ? Border.all(color: Colors.white, width: 2) : null,
                        ),
                        alignment: Alignment.center,
                        child: Text('${idx + 1}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
                      ),
                      if (st == 'ANSWERED_REVIEW')
                        const Positioned(
                          right: 3,
                          bottom: 3,
                          child: CircleAvatar(radius: 4, backgroundColor: Color(0xFF10B981)),
                        ),
                    ],
                  ),
                );
              }),
            ),
            const SizedBox(height: 20),
            ElevatedButton(
              onPressed: () {
                Navigator.pop(ctx);
                _showSubmitConfirm();
              },
              style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), minimumSize: const Size.fromHeight(44)),
              child: const Text('Submit Exam', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
            ),
          ],
        ),
      ),
    );
  }

  void _showSubmitConfirm() {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: const Color(0xFF1E293B),
        title: const Text('Submit Test?', style: TextStyle(color: Colors.white)),
        content: Text('You have answered ${answers.length} out of ${questions.length} questions.', style: const TextStyle(color: Color(0xFF94A3B8))),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Continue Test', style: TextStyle(color: Colors.white70))),
          ElevatedButton(
            onPressed: () {
              Navigator.pop(ctx);
              _submitExam();
            },
            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981)),
            child: const Text('Yes, Submit', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
          ),
        ],
      ),
    );
  }

  // --- RESULTS UI ---
  Widget _buildResultScreen() {
    final secSummary = (_secureResultPayload?['score_summary'] as Map?)?.cast<String, dynamic>();
    final youtubeUrl = (_secureResultPayload?['youtube_url'] ?? _secureExamMeta?['youtube_url'] ?? '').toString().trim();
    final hasSolutionVideo = extractEduYouTubeVideoId(youtubeUrl).isNotEmpty;
    final accuracy = secSummary != null
        ? '${secSummary['accuracy_pct'] ?? 0}'
        : (questions.isNotEmpty ? ((score / questions.length) * 100).toStringAsFixed(1) : '0');
    final proctorStatus = (secSummary?['proctor_status'] ?? '').toString();
    final isOpenPractice = proctorStatus == 'open_practice' || (_secureExamMeta != null && _secureExamMeta?['strict_cbt'] == false);
    final proctorClean = !isOpenPractice && proctorStatus != 'flagged' && _violationCount == 0;
    final badgeColor = isOpenPractice
        ? const Color(0xFF38BDF8)
        : (proctorClean ? const Color(0xFF10B981) : const Color(0xFFF59E0B));
    final badgeText = isOpenPractice
        ? '📘 Open Practice Attempt (Proctoring Off)'
        : (proctorClean ? '🛡️ Verified Clean CBT (0 Violations)' : '⚠️ Proctoring Flag ($_violationCount Violations)');

    return Scaffold(
      backgroundColor: const Color(0xFF0A0F1E),
      appBar: AppBar(
        title: const Text('Verified CBT Scorecard', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
        backgroundColor: const Color(0xFF1E293B),
        leading: IconButton(
          icon: const Icon(LucideIcons.arrowLeft, color: Colors.white),
          onPressed: () => setState(() => viewMode = 'hub'),
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            color: const Color(0xFF1E293B),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
            child: Padding(
              padding: const EdgeInsets.all(20.0),
              child: Column(
                children: [
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: badgeColor.withValues(alpha: 0.16),
                      borderRadius: BorderRadius.circular(99),
                    ),
                    child: Text(
                      badgeText,
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                        color: isOpenPractice ? const Color(0xFF7DD3FC) : (proctorClean ? const Color(0xFF6EE7B7) : const Color(0xFFFBBF24)),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  CircleAvatar(
                    radius: 38,
                    backgroundColor: const Color(0xFF8B5CF6).withValues(alpha: 0.2),
                    child: Text('$accuracy%', style: const TextStyle(color: Color(0xFF8B5CF6), fontSize: 19, fontWeight: FontWeight.bold)),
                  ),
                  const SizedBox(height: 12),
                  Text(
                    secSummary != null
                        ? 'Net Marks: ${secSummary['net_marks']} / ${secSummary['max_marks']}'
                        : 'Score: $score / ${questions.length}',
                    style: const TextStyle(color: Colors.white, fontSize: 21, fontWeight: FontWeight.bold),
                  ),
                  if (secSummary != null) ...[
                    const SizedBox(height: 4),
                    Text(
                      '${secSummary['correct_count']}✅ Correct · ${secSummary['wrong_count']}❌ Wrong (-${secSummary['negative_marks_deducted']}) · ${secSummary['skipped_count']} Skipped',
                      style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      alignment: WrapAlignment.center,
                      children: [
                        if (secSummary['cohort_percentile'] != null)
                          Chip(
                            backgroundColor: const Color(0xFF0EA5E9).withValues(alpha: 0.16),
                            side: const BorderSide(color: Color(0xFF38BDF8)),
                            label: Text('📊 ${secSummary['cohort_percentile']}%ile Rank', style: const TextStyle(color: Color(0xFF7DD3FC), fontSize: 11, fontWeight: FontWeight.w800)),
                          ),
                        Chip(
                          backgroundColor: const Color(0xFF8B5CF6).withValues(alpha: 0.16),
                          side: const BorderSide(color: Color(0xFFA78BFA)),
                          label: Text(
                            '⏱️ ${secSummary['avg_seconds_per_question'] ?? 0}s/Q · 🔁 ${secSummary['sm2_queued_count'] ?? secSummary['wrong_count'] ?? 0} To Revise',
                            style: const TextStyle(color: Color(0xFFD8B4FE), fontSize: 11, fontWeight: FontWeight.w800),
                          ),
                        ),
                      ],
                    ),
                    if (secSummary['cutoff_prediction'] is Map) ...[
                      const SizedBox(height: 8),
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: const Color(0xFF0EA5E9).withValues(alpha: 0.10),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xFF38BDF8).withValues(alpha: 0.4)),
                        ),
                        child: Text(
                          '🎯 ${secSummary['cutoff_prediction']['band'] ?? ''}: ${secSummary['cutoff_prediction']['detail'] ?? ''}',
                          textAlign: TextAlign.center,
                          style: const TextStyle(color: Color(0xFF7DD3FC), fontSize: 11.5, fontWeight: FontWeight.w700),
                        ),
                      ),
                    ],
                  ],
                  const SizedBox(height: 14),
                  if (_secureResultPayload?['day_unlock'] is Map &&
                      _secureResultPayload!['day_unlock']['unlocked_next'] == true) ...[
                    Container(
                      padding: const EdgeInsets.all(12),
                      margin: const EdgeInsets.only(bottom: 12),
                      decoration: BoxDecoration(
                        color: const Color(0xFF10B981).withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.55)),
                      ),
                      child: Column(
                        children: [
                          Text(
                            '🎉 Day ${secSummary?['day_number'] ?? _cbtDay} Complete! Day ${_secureResultPayload!['day_unlock']['unlocked_day']} Unlocked!',
                            textAlign: TextAlign.center,
                            style: const TextStyle(color: Color(0xFF6EE7B7), fontWeight: FontWeight.w900, fontSize: 13),
                          ),
                          const SizedBox(height: 4),
                          const Text(
                            'Same-Day Capacity Rule active — continue straight to the next day right now!',
                            textAlign: TextAlign.center,
                            style: TextStyle(color: Color(0xFFCBD5E1), fontSize: 11),
                          ),
                          const SizedBox(height: 8),
                          ElevatedButton.icon(
                            onPressed: () {
                              final nextD = int.tryParse('${_secureResultPayload!['day_unlock']['unlocked_day'] ?? (_cbtDay + 1)}') ?? (_cbtDay + 1);
                              setState(() {
                                _cbtDay = nextD;
                                _unlockedDay = nextD;
                                viewMode = 'hub';
                              });
                              _loadCourseCbtSchedule(syncFromProfile: false);
                            },
                            icon: const Icon(LucideIcons.rocket, size: 15),
                            label: Text('Start Day ${_secureResultPayload!['day_unlock']['unlocked_day']} CBT →', style: const TextStyle(fontWeight: FontWeight.w900)),
                            style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black),
                          ),
                        ],
                      ),
                    ),
                  ],
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      ElevatedButton.icon(
                        onPressed: () {
                          if (_secureExamMeta != null) {
                            _launchSecureServerCbt(
                              int.tryParse('${_secureExamMeta?['day_number'] ?? 1}') ?? 1,
                              int.tryParse('${_secureExamMeta?['hour_number'] ?? 1}') ?? 1,
                              (_secureExamMeta?['sections'] is List && (_secureExamMeta!['sections'] as List).isNotEmpty)
                                  ? _secureExamMeta!['sections'][0].toString()
                                  : '',
                              seriesItemId: (_secureExamMeta?['series_item_id'] ?? '').toString(),
                            );
                          } else {
                            setState(() => viewMode = 'hub');
                          }
                        },
                        icon: const Icon(LucideIcons.rotateCcw, size: 16, color: Colors.white),
                        label: const Text('Retake CBT', style: TextStyle(color: Colors.white)),
                        style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF8B5CF6)),
                      ),
                      const SizedBox(width: 12),
                      OutlinedButton(
                        onPressed: () => setState(() => viewMode = 'hub'),
                        child: const Text('Back to Hub', style: TextStyle(color: Color(0xFF94A3B8))),
                      ),
                    ],
                  ),
                  if ((num.tryParse('${secSummary?['wrong_count'] ?? 0}') ?? 0) > 0 ||
                      secSummary?['passed'] != true) ...[
                    const SizedBox(height: 10),
                    OutlinedButton.icon(
                      onPressed: () => context.go('/teacho'),
                      icon: const Icon(LucideIcons.bookOpen, size: 14, color: Color(0xFF38BDF8)),
                      label: const Text('Revise Weak Concept in TuTo →', style: TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.w800)),
                    ),
                  ],
                ],
              ),
            ),
          ),
          if (hasSolutionVideo) ...[
            const SizedBox(height: 16),
            const Text('🎥 Exam Solution & Concept Discussion', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 15)),
            const SizedBox(height: 8),
            EduYoutubePlayer(
              videoUrlOrId: youtubeUrl,
              title: (secSummary?['exam_title'] ?? activeTest?['displayTitle'] ?? 'Solution Video').toString(),
            ),
          ],
          const SizedBox(height: 18),
          const Text('Detailed Review', style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 18)),
          const SizedBox(height: 12),
          ...List.generate(questions.length, (idx) {
            final q = questions[idx];
            final isServerReview = q['picked_option'] != null || (q['correct_option'] != null && q['question_en'] != null);
            final uAns = isServerReview ? q['picked_option'] : answers[idx];
            final cAns = q['correct_answer'] ?? q['correct_option'] ?? q['correctAnswer'] ?? q['answer'];
            final isCorrect = isServerReview
                ? q['status'] == 'correct'
                : (uAns != null && cAns != null && (uAns.toString().trim().toLowerCase() == cAns.toString().trim().toLowerCase() || uAns.toString().startsWith('$cAns)')));
            final qTitle = (q['question_en'] ?? q['question'] ?? q['question_text'] ?? '').toString();
            final expText = (q['explanation_en'] ?? q['explanation'] ?? '').toString();

            return Card(
              color: const Color(0xFF1E293B),
              margin: const EdgeInsets.only(bottom: 12),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14),
                side: BorderSide(color: isCorrect ? const Color(0xFF10B981).withValues(alpha: 0.5) : const Color(0xFFEF4444).withValues(alpha: 0.5)),
              ),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Q${idx + 1}. $qTitle', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 14)),
                    const SizedBox(height: 8),
                    Text('Your Answer: ${uAns ?? 'Not Answered'}', style: TextStyle(color: isCorrect ? const Color(0xFF10B981) : const Color(0xFFEF4444), fontSize: 12, fontWeight: FontWeight.bold)),
                    Text('Correct Answer: $cAns', style: const TextStyle(color: Color(0xFF10B981), fontSize: 12, fontWeight: FontWeight.bold)),
                    if (expText.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Text('Explanation: $expText', style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11)),
                    ],
                    if ((q['book_source_ref'] ?? '').toString().isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text('📖 Source: ${q['book_source_ref']}', style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 11, fontWeight: FontWeight.w600)),
                    ],
                    const SizedBox(height: 8),
                    Align(
                      alignment: Alignment.centerRight,
                      child: OutlinedButton.icon(
                        onPressed: () async {
                          final messenger = ScaffoldMessenger.of(context);
                          final prefs = await SharedPreferences.getInstance();
                          final phone = prefs.getString('user_phone') ?? prefs.getString('user-phone') ?? '';
                          if (phone.length < 10) return;
                          final eduBase = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
                          await http.post(
                            Uri.parse('$eduBase/api/edu/bookmarks'),
                            headers: {'Content-Type': 'application/json'},
                            body: jsonEncode({
                              'phone': phone,
                              'item_type': 'question',
                              'item_ref_id': 'testo_q_${q['id'] ?? idx}_${qTitle.hashCode}',
                              'subject': (q['subject'] ?? activeTest?['subject'] ?? 'General').toString(),
                              'title': qTitle.length > 110 ? qTitle.substring(0, 110) : qTitle,
                              'content_json': {'text': '$qTitle\nCorrect: $cAns\n${q['explanation'] ?? ''}'},
                            }),
                          ).catchError((_) => http.Response('', 500));
                          messenger.showSnackBar(const SnackBar(content: Text('Saved to AISOLOGY Revision Vault!')));
                        },
                        icon: const Icon(LucideIcons.bookmarkPlus, size: 14, color: Color(0xFF10B981)),
                        label: const Text('Bookmark Q', style: TextStyle(color: Color(0xFF10B981), fontSize: 11.5)),
                      ),
                    ),
                  ],
                ),
              ),
            );
          }),
        ],
      ),
    );
  }

  // --- HUB UI (STRICTLY SELECTED PROFILE + SELECTED COURSE TESTO DASHBOARD) ---
  @override
  Widget build(BuildContext context) {
    if (viewMode == 'exam') return _buildExamScreen();
    if (viewMode == 'result') return _buildResultScreen();

    return Scaffold(
      backgroundColor: const Color(0xFF0A0F1E),
      appBar: AppBar(
        title: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('AISOLOGY TestO CBT', style: TextStyle(fontWeight: FontWeight.bold, color: Colors.white, fontSize: 16)),
            Text('The Study of Super-Intelligence', style: TextStyle(fontSize: 10, color: Color(0xFF34D399), fontWeight: FontWeight.w600)),
          ],
        ),
        backgroundColor: const Color(0xFF0A0F1E),
        elevation: 0,
      ),
      body: _buildCourseWise365CbtHub(),
    );
  }

  Widget _buildCourseWise365CbtHub() {
    final fallbackTracks = <Map<String, String>>[
      {'key': 'lkg', 'label': 'LKG Foundation'},
      {'key': 'ukg', 'label': 'UKG Mastery'},
      {'key': 'class_1', 'label': 'Class 1'},
      {'key': 'class_2', 'label': 'Class 2'},
      {'key': 'class_3', 'label': 'Class 3'},
      {'key': 'class_4', 'label': 'Class 4'},
      {'key': 'class_5', 'label': 'Class 5'},
      {'key': 'class_6', 'label': 'Class 6'},
      {'key': 'class_7', 'label': 'Class 7'},
      {'key': 'class_8', 'label': 'Class 8'},
      {'key': 'class_9', 'label': 'Class 9'},
      {'key': 'class_10', 'label': 'Class 10 Board (SSLC / CBSE)'},
      {'key': 'class_11', 'label': 'Class 11 (+1)'},
      {'key': 'class_12', 'label': 'Class 12 Board (+2)'},
      {'key': 'international', 'label': 'International School'},
      {'key': 'college_ug', 'label': 'College UG'},
      {'key': 'college_engg', 'label': 'College Engineering'},
      {'key': 'neet', 'label': 'NEET (UG) Medical'},
      {'key': 'jee', 'label': 'JEE Main & Advanced'},
      {'key': 'banking', 'label': 'Banking (IBPS / SBI / RBI)'},
      {'key': 'tnpsc_4', 'label': 'TNPSC Group 4 & VAO'},
      {'key': 'tnpsc_2', 'label': 'TNPSC Group 2 & 2A'},
      {'key': 'tnpsc_1', 'label': 'TNPSC Group 1'},
      {'key': 'tnusrb', 'label': 'TNUSRB Police SI / PC'},
      {'key': 'trb_tet', 'label': 'TRB & TNTET'},
      {'key': 'ssc', 'label': 'SSC CGL / CHSL / RRB'},
      {'key': 'upsc', 'label': 'UPSC CSE (IAS / IPS)'},
      {'key': 'mba', 'label': 'MBA (CAT / TANCET)'},
    ];
    final trackOptions = _cbtCatalog.isNotEmpty
        ? _cbtCatalog
            .map((t) => {'key': t['key'].toString(), 'label': (t['label'] ?? t['short'] ?? t['key']).toString()})
            .toList()
        : fallbackTracks;
    final activeTrackVal = trackOptions.any((t) => t['key'] == _cbtTrack)
        ? _cbtTrack
        : trackOptions.first['key']!;

    final boardOptions = _supportedBoards.isNotEmpty
        ? _supportedBoards
            .map((b) => (b['id'].toString(), '${_boardLocked ? '🔒 ' : ''}${(_cbtTamilLang && (b['label_ta'] ?? '').toString().isNotEmpty ? b['label_ta'] : b['label']).toString()}'))
            .toList()
        : const [
            ('TNSB', '📗 TNSB'),
            ('CBSE', '📘 CBSE'),
            ('INTL', '🌍 INTL'),
            ('ALL', '🌐 All/Nat.'),
          ];
    final activeBoardVal = boardOptions.any((b) => b.$1 == _cbtBoard) ? _cbtBoard : boardOptions.first.$1;
    final strictCount = _cbtScheduleSlots.where((s) => s['strict_cbt'] != false).length;
    final secLabel = _cbtScheduleSlots.isEmpty
        ? '...'
        : (strictCount == 0 ? '🔓 Open' : (strictCount == _cbtScheduleSlots.length ? '🔒 Strict' : '🛡️ $strictCount/8'));

    return RefreshIndicator(
      onRefresh: () => _loadCourseCbtSchedule(syncFromProfile: false),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
        children: [
          Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: const Color(0xFF0F172A),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFF38BDF8).withValues(alpha: 0.35)),
            ),
            child: Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(8),
                  child: Image.asset('assets/vis_testo_exam.jpg', width: 92, height: 52, fit: BoxFit.cover),
                ),
                const SizedBox(width: 10),
                const Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('🛡️ Timed CBT Exam & Instant Score', style: TextStyle(color: Color(0xFF7DD3FC), fontSize: 11.5, fontWeight: FontWeight.w900)),
                      SizedBox(height: 2),
                      Text('Linked to your course Day plan, Solution Video & Separate Test Series.', maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(color: Color(0xFFCBD5E1), fontSize: 10)),
                    ],
                  ),
                ),
              ],
            ),
          ),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFF111827),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFF1E293B)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (_familyLearners.isNotEmpty) ...[
                  const Text('Selected Profile', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 10.5, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 6),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: _familyLearners.map((l) {
                        final key = l['learner_key'].toString();
                        final sel = key == _activeLearnerKey;
                        return Padding(
                          padding: const EdgeInsets.only(right: 6),
                          child: ChoiceChip(
                            label: Text(
                              '${key == 'primary' ? '👤' : '🎓'} ${l['learner_name'] ?? 'Learner'} · ${(l['track_key'] ?? '').toString().toUpperCase()}',
                              style: TextStyle(fontSize: 11, color: sel ? Colors.black : Colors.white, fontWeight: FontWeight.w700),
                            ),
                            selected: sel,
                            selectedColor: const Color(0xFF10B981),
                            backgroundColor: const Color(0xFF1E293B),
                            onSelected: (_) => _switchProfileLearner(key),
                          ),
                        );
                      }).toList(),
                    ),
                  ),
                  const SizedBox(height: 10),
                ],
                Row(
                  children: [
                    Expanded(
                      flex: 3,
                      child: DropdownButtonFormField<String>(
                        key: ValueKey('track_$activeTrackVal'),
                        initialValue: activeTrackVal,
                        isExpanded: true,
                        dropdownColor: const Color(0xFF0F172A),
                        style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700),
                        decoration: InputDecoration(
                          labelText: 'Select Course',
                          labelStyle: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          filled: true,
                          fillColor: const Color(0xFF0A0F1E),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: Color(0xFF334155))),
                          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: Color(0xFF334155))),
                        ),
                        items: trackOptions
                            .map((t) => DropdownMenuItem<String>(value: t['key'], child: Text(t['label']!, overflow: TextOverflow.ellipsis)))
                            .toList(),
                        onChanged: (v) async {
                          if (v == null) return;
                          final prefs = await SharedPreferences.getInstance();
                          await prefs.setString('supro_edu_track', v);
                          setState(() => _cbtTrack = v);
                          await _loadCourseCbtSchedule(syncFromProfile: false, trackJustChanged: true);
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      flex: 2,
                      child: DropdownButtonFormField<String>(
                        key: ValueKey('board_${activeBoardVal}_$_boardLocked'),
                        initialValue: activeBoardVal,
                        isExpanded: true,
                        dropdownColor: const Color(0xFF0F172A),
                        style: TextStyle(color: _boardLocked ? const Color(0xFF94A3B8) : Colors.white, fontSize: 12, fontWeight: FontWeight.w700),
                        decoration: InputDecoration(
                          labelText: _boardLocked ? 'Syllabus (Locked)' : 'Board',
                          labelStyle: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          filled: true,
                          fillColor: const Color(0xFF0A0F1E),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: Color(0xFF334155))),
                          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: Color(0xFF334155))),
                        ),
                        items: boardOptions
                            .map((b) => DropdownMenuItem<String>(value: b.$1, child: Text(b.$2, overflow: TextOverflow.ellipsis)))
                            .toList(),
                        onChanged: _boardLocked
                            ? null
                            : (v) async {
                                if (v == null) return;
                                final prefs = await SharedPreferences.getInstance();
                                await prefs.setString('supro_edu_board', v);
                                setState(() => _cbtBoard = v);
                                await _loadCourseCbtSchedule(syncFromProfile: false);
                              },
                      ),
                    ),
                  ],
                ),
                if (_termOptions.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        ..._termOptions.map((t) {
                          final startDay = int.tryParse('${t['start_day'] ?? 1}') ?? 1;
                          final endDay = int.tryParse('${t['end_day'] ?? 365}') ?? 365;
                          final isAct = _cbtDay >= startDay && _cbtDay <= endDay;
                          final lbl = (_cbtTamilLang && (t['label_ta'] ?? '').toString().isNotEmpty ? t['label_ta'] : t['label']).toString();
                          return Padding(
                            padding: const EdgeInsets.only(right: 6),
                            child: ChoiceChip(
                              label: Text('$lbl (D$startDay)', style: TextStyle(fontSize: 10.5, color: isAct ? Colors.black : Colors.white, fontWeight: FontWeight.w700)),
                              selected: isAct,
                              selectedColor: const Color(0xFF10B981),
                              backgroundColor: const Color(0xFF1E293B),
                              onSelected: (_) {
                                setState(() => _cbtDay = startDay);
                                _loadCourseCbtSchedule(syncFromProfile: false);
                              },
                            ),
                          );
                        }),
                        ChoiceChip(
                          label: Text('🏆 Grand (D365)', style: TextStyle(fontSize: 10.5, color: _cbtDay == 365 ? Colors.black : const Color(0xFFFDE68A), fontWeight: FontWeight.w700)),
                          selected: _cbtDay == 365,
                          selectedColor: const Color(0xFFF59E0B),
                          backgroundColor: const Color(0xFF1E293B),
                          onSelected: (_) {
                            setState(() => _cbtDay = 365);
                            _loadCourseCbtSchedule(syncFromProfile: false);
                          },
                        ),
                      ],
                    ),
                  ),
                ],
                const SizedBox(height: 8),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Row(
                      children: [
                        IconButton(
                          visualDensity: VisualDensity.compact,
                          onPressed: _cbtDay > 1
                              ? () {
                                  setState(() => _cbtDay--);
                                  _loadCourseCbtSchedule(syncFromProfile: false);
                                }
                              : null,
                          icon: const Icon(LucideIcons.chevronLeft, color: Colors.white, size: 16),
                        ),
                        Text('Day $_cbtDay / 365', style: const TextStyle(color: Color(0xFF10B981), fontWeight: FontWeight.w900, fontSize: 12)),
                        IconButton(
                          visualDensity: VisualDensity.compact,
                          onPressed: _cbtDay < 365
                              ? () {
                                  setState(() => _cbtDay++);
                                  _loadCourseCbtSchedule(syncFromProfile: false);
                                }
                              : null,
                          icon: const Icon(LucideIcons.chevronRight, color: Colors.white, size: 16),
                        ),
                      ],
                    ),
                    TextButton.icon(
                      onPressed: _saveSelectedCourseDefault,
                      icon: const Icon(LucideIcons.bookmarkCheck, size: 14, color: Color(0xFF38BDF8)),
                      label: const Text('Save Default', style: TextStyle(color: Color(0xFF38BDF8), fontSize: 11, fontWeight: FontWeight.w800)),
                    ),
                  ],
                ),
                Text(
                  '${_cbtPattern['patternName'] ?? 'CBT'} · +${_cbtPattern['positiveMark'] ?? 1} / -${_cbtPattern['negativeMark'] ?? 0}',
                  style: const TextStyle(color: Color(0xFFFBBF24), fontSize: 10.5, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    _testoKpiTile('Day Done', '$_dayCompletedHours/${_cbtScheduleSlots.isEmpty ? 8 : _cbtScheduleSlots.length} Hrs', const Color(0xFF38BDF8)),
                    const SizedBox(width: 6),
                    _testoKpiTile('Attempts', '${_historySummary['attempts'] ?? 0} (D$_unlockedDay)', const Color(0xFF10B981)),
                    const SizedBox(width: 6),
                    _testoKpiTile('Accuracy', '${_historySummary['avg_accuracy'] ?? 0}%', const Color(0xFFA78BFA)),
                    const SizedBox(width: 6),
                    _testoKpiTile('Security', secLabel, const Color(0xFFFBBF24)),
                  ],
                ),
              ],
            ),
          ),
          if (_integritySummary != null) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFF0F172A),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: const Color(0xFF38BDF8).withValues(alpha: 0.35)),
              ),
              child: Row(
                children: [
                  const Icon(LucideIcons.link2, size: 14, color: Color(0xFF38BDF8)),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'TuTo ↔ TestO: Studied ${_integritySummary!['tuto_completed_hours'] ?? 0}/8 · CBT ${_integritySummary!['cbt_completed_hours'] ?? 0}/8${(_integritySummary!['recommended_next_step'] ?? '').toString().isNotEmpty ? ' · Next: ${_integritySummary!['recommended_next_step']}' : ''}',
                      style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 11, fontWeight: FontWeight.w700),
                    ),
                  ),
                  TextButton(
                    onPressed: () => context.go('/teacho'),
                    style: TextButton.styleFrom(minimumSize: Size.zero, padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2)),
                    child: const Text('TuTo →', style: TextStyle(color: Color(0xFF38BDF8), fontSize: 11, fontWeight: FontWeight.w900)),
                  ),
                ],
              ),
            ),
          ],
          if (_daysWindow.isNotEmpty) ...[
            const SizedBox(height: 10),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: _daysWindow.map((dw) {
                  final dNum = int.tryParse('${dw['day'] ?? 1}') ?? 1;
                  final locked = dw['locked'] == true;
                  final done = dw['completed'] == true;
                  final selected = dNum == _cbtDay;
                  final icon = done ? '✅' : (locked ? '🔒' : '▶️');
                  return Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ChoiceChip(
                      label: Text('$icon D$dNum', style: TextStyle(fontSize: 11, color: selected ? Colors.black : (locked ? const Color(0xFF64748B) : Colors.white), fontWeight: FontWeight.w800)),
                      selected: selected,
                      selectedColor: const Color(0xFF10B981),
                      backgroundColor: const Color(0xFF1E293B),
                      onSelected: (_) {
                        setState(() => _cbtDay = dNum);
                        _loadCourseCbtSchedule(syncFromProfile: false);
                      },
                    ),
                  );
                }).toList(),
              ),
            ),
          ],
          const SizedBox(height: 12),
          if (_loadingSchedule)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 40),
              child: Center(child: CircularProgressIndicator(color: Color(0xFF10B981))),
            )
          else if (_dayLocked)
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: const Color(0xFFF59E0B).withValues(alpha: 0.09),
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: const Color(0xFFF59E0B).withValues(alpha: 0.5)),
              ),
              child: Column(
                children: [
                  const Text('🔒', style: TextStyle(fontSize: 28)),
                  const SizedBox(height: 6),
                  Text('Day $_cbtDay Locked — Complete Day $_unlockedDay First', textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w900)),
                  const SizedBox(height: 6),
                  Text(
                    'Finish $_requiredHours hours (or Hour 8 Grand CBT) on Day $_unlockedDay to unlock Day $_cbtDay immediately — no daily waiting!',
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 12),
                  ),
                  const SizedBox(height: 12),
                  ElevatedButton.icon(
                    onPressed: () {
                      setState(() => _cbtDay = _unlockedDay);
                      _loadCourseCbtSchedule(syncFromProfile: false);
                    },
                    icon: const Icon(LucideIcons.play, size: 15),
                    label: Text('Jump to Day $_unlockedDay →', style: const TextStyle(fontWeight: FontWeight.w900)),
                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black),
                  ),
                ],
              ),
            )
          else
            ...List.generate(_cbtScheduleSlots.length, (i) {
              final s = _cbtScheduleSlots[i];
              final yt = (s['youtube_url'] ?? '').toString().trim();
              final hasYt = extractEduYouTubeVideoId(yt).isNotEmpty;
              final isStrictSlot = s['strict_cbt'] != false;
              final hr = int.tryParse('${s['hour_number'] ?? i + 1}') ?? (i + 1);
              final att = s['attempt'] is Map ? Map<String, dynamic>.from(s['attempt'] as Map) : null;
              final tutoLink = s['tuto_link'] is Map ? Map<String, dynamic>.from(s['tuto_link'] as Map) : null;
              final gForm = (s['google_form_url'] ?? '').toString().trim();
              return Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: att != null ? const Color(0xFF10B981).withValues(alpha: 0.06) : const Color(0xFF111827),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(
                    color: att != null
                        ? const Color(0xFF10B981).withValues(alpha: 0.75)
                        : (s['is_admin_published'] == true
                            ? const Color(0xFF38BDF8).withValues(alpha: 0.45)
                            : const Color(0xFF1E293B)),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          '⏰ Hour $hr/8 · ${s['slot_time'] ?? ''}',
                          style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 11, fontWeight: FontWeight.w800),
                        ),
                        Text(
                          att != null
                              ? '✅ ${att['net_marks']}/${att['max_marks']} (${att['accuracy_pct']}%)'
                              : '${isStrictSlot ? '🔒 Strict' : '🔓 Open'} · ${s['has_custom_questions'] == true ? '☁️ ${s['question_count']} Qs' : '${s['question_count'] ?? 10} Qs'}',
                          style: TextStyle(
                            color: att != null ? const Color(0xFF6EE7B7) : (isStrictSlot ? const Color(0xFFFBBF24) : const Color(0xFF38BDF8)),
                            fontSize: 10,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text((s['exam_title'] ?? '').toString(), style: const TextStyle(color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 2),
                    Text(
                      '${s['subject'] ?? ''} · ${s['duration_minutes'] ?? 20}m · +${s['positive_mark'] ?? 1}/-${s['negative_mark'] ?? 0} · ${isStrictSlot ? 'Proctored CBT' : 'Open Practice'}',
                      style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11),
                    ),
                    if (tutoLink != null) ...[
                      const SizedBox(height: 4),
                      Text(
                        '📘 TuTo: ${tutoLink['topic'] ?? s['subject'] ?? ''}${tutoLink['tuto_completed'] == true ? ' (✅ Studied)' : ''}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(color: Color(0xFF7DD3FC), fontSize: 10.5, fontWeight: FontWeight.w600),
                      ),
                    ],
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        if (att != null) ...[
                          Expanded(
                            child: ElevatedButton.icon(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFF38BDF8),
                                foregroundColor: Colors.black,
                                padding: const EdgeInsets.symmetric(vertical: 8),
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                              ),
                              onPressed: () => _openSubmittedReview((att['session_token'] ?? '').toString()),
                              icon: const Icon(LucideIcons.barChart2, size: 14),
                              label: const Text('Review Scorecard', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w900)),
                            ),
                          ),
                          const SizedBox(width: 6),
                          OutlinedButton(
                            style: OutlinedButton.styleFrom(
                              foregroundColor: const Color(0xFFCBD5E1),
                              side: const BorderSide(color: Color(0xFF334155)),
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                            onPressed: () => _launchSecureServerCbt(_cbtDay, hr, (s['subject'] ?? '').toString()),
                            child: const Text('Retake', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                          ),
                        ] else
                          Expanded(
                            child: ElevatedButton.icon(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: isStrictSlot ? const Color(0xFF10B981) : const Color(0xFF38BDF8),
                                foregroundColor: Colors.black,
                                padding: const EdgeInsets.symmetric(vertical: 8),
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                              ),
                              onPressed: () => _launchSecureServerCbt(_cbtDay, hr, (s['subject'] ?? '').toString()),
                              icon: Icon(isStrictSlot ? LucideIcons.shieldCheck : LucideIcons.play, size: 14),
                              label: Text(isStrictSlot ? 'Start Secure CBT' : 'Start Practice CBT', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w900)),
                            ),
                          ),
                        if (hasYt) ...[
                          const SizedBox(width: 8),
                          OutlinedButton.icon(
                            style: OutlinedButton.styleFrom(
                              foregroundColor: const Color(0xFFFDA4AF),
                              side: const BorderSide(color: Color(0xFFF43F5E)),
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                            onPressed: () => EduYoutubePlayerSheet.show(
                              context,
                              videoUrlOrId: yt,
                              title: (s['exam_title'] ?? 'Solution Video').toString(),
                              subject: (s['subject'] ?? '').toString(),
                              hourNumber: hr,
                              dayNumber: _cbtDay,
                            ),
                            icon: const Icon(LucideIcons.play, size: 13),
                            label: const Text('Video', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                          ),
                        ],
                        if (gForm.isNotEmpty) ...[
                          const SizedBox(width: 8),
                          OutlinedButton(
                            style: OutlinedButton.styleFrom(
                              foregroundColor: const Color(0xFF93C5FD),
                              side: const BorderSide(color: Color(0xFF3B82F6)),
                              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 8),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                            ),
                            onPressed: () => _openExternalUrl(gForm),
                            child: const Text('📋 Form', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                          ),
                        ],
                      ],
                    ),
                  ],
                ),
              );
            }),
          if (_separateSeries.isNotEmpty) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFF111827),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: const Color(0xFF38BDF8).withValues(alpha: 0.35)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('🎯 Separate Test Series (Selected Course)', style: TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 8),
                  ..._separateSeries.expand((ser) {
                    final items = (ser['items'] as List?) ?? [];
                    return items.map((rawIt) {
                      final it = Map<String, dynamic>.from(rawIt as Map);
                      final att = it['attempt'] is Map ? Map<String, dynamic>.from(it['attempt'] as Map) : null;
                      final itemId = '${it['id'] ?? ''}';
                      return Container(
                        margin: const EdgeInsets.only(bottom: 8),
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: const Color(0xFF0A0F1E),
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(color: const Color(0xFF1E293B)),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('${ser['title'] ?? 'Series'} · ${it['test_title'] ?? ''}', style: const TextStyle(color: Colors.white, fontSize: 12.5, fontWeight: FontWeight.w800)),
                            const SizedBox(height: 2),
                            Text('${it['subject'] ?? 'Mixed'} · ${it['question_count'] ?? 10} Qs · ${it['duration_minutes'] ?? 20}m', style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 10.5)),
                            const SizedBox(height: 6),
                            Row(
                              children: [
                                if (att != null) ...[
                                  Expanded(
                                    child: ElevatedButton(
                                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF38BDF8), foregroundColor: Colors.black, padding: const EdgeInsets.symmetric(vertical: 7)),
                                      onPressed: () => _openSubmittedReview('${att['session_token'] ?? ''}'),
                                      child: Text('Scorecard (${att['accuracy_pct'] ?? 0}%)', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w900)),
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                ],
                                Expanded(
                                  child: ElevatedButton(
                                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black, padding: const EdgeInsets.symmetric(vertical: 7)),
                                    onPressed: () => _launchSecureServerCbt(1, 1, '${it['subject'] ?? 'Mixed'}', seriesItemId: itemId),
                                    child: Text(att != null ? 'Retake Series' : 'Start Series CBT →', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w900)),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      );
                    });
                  }),
                ],
              ),
            ),
          ],
          if (_courseResources.isNotEmpty) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFF111827),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: const Color(0xFFA855F7).withValues(alpha: 0.35)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('📎 One-Liner PDFs & Course Study Sheets', style: TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 6),
                  ..._courseResources.map((r) {
                    final hasPdf = r['study_payload'] != null;
                    final src = (r['source_url'] ?? '').toString();
                    return Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text((r['title'] ?? 'Study Sheet').toString(), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 11.5, fontWeight: FontWeight.w600)),
                          ),
                          if (hasPdf)
                            TextButton(
                              onPressed: () => _openExternalUrl('$_apiBase/api/testo/resources/${r['id']}/pdf'),
                              child: const Text('📄 PDF', style: TextStyle(fontSize: 11, color: Color(0xFF6EE7B7), fontWeight: FontWeight.w900)),
                            ),
                          if (src.isNotEmpty)
                            TextButton(
                              onPressed: () => _openExternalUrl(src),
                              child: const Text('🔗 Open', style: TextStyle(fontSize: 11, color: Color(0xFF38BDF8), fontWeight: FontWeight.w900)),
                            ),
                        ],
                      ),
                    );
                  }),
                ],
              ),
            ),
          ],
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFF111827),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFF1E293B)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('🏆 Course & Profile Verified CBT History', style: TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                if (_courseHistory.isEmpty)
                  const Text('No attempts yet for this selected profile & course.', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5))
                else
                  ..._courseHistory.map((h) {
                    final sc = (h['score_summary'] as Map?)?.cast<String, dynamic>() ?? {};
                    return InkWell(
                      onTap: () => _openSubmittedReview((h['session_token'] ?? '').toString()),
                      borderRadius: BorderRadius.circular(8),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 5),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text(
                                'D${h['day_number'] ?? 1}·H${h['hour_number'] ?? 1} ${h['exam_title'] ?? ''}',
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(color: Colors.white, fontSize: 11.5, fontWeight: FontWeight.w600),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Text(
                              '${sc['net_marks'] ?? 0}/${sc['max_marks'] ?? 0} (${sc['accuracy_pct'] ?? 0}%) Review →',
                              style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 11, fontWeight: FontWeight.w800),
                            ),
                          ],
                        ),
                      ),
                    );
                  }),
              ],
            ),
          ),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFF111827),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFF38BDF8).withValues(alpha: 0.35)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    const Text('🥇 Cohort Leaderboard & Sunday Mega Test', style: TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w800)),
                    if (_isOfflineCached)
                      const Text('Offline Mode', style: TextStyle(color: Color(0xFFFBBF24), fontSize: 10.5, fontWeight: FontWeight.w800)),
                  ],
                ),
                if (_sundayMegaTest.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    '${_sundayMegaTest['title'] ?? ''} · Next: ${_sundayMegaTest['next_date_ist'] ?? ''} (${_sundayMegaTest['window_ist'] ?? ''})',
                    style: const TextStyle(color: Color(0xFF7DD3FC), fontSize: 11),
                  ),
                ],
                const SizedBox(height: 6),
                if (_leaderboard.isEmpty)
                  const Text('Complete a CBT to enter this course’s live percentile leaderboard.', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5))
                else
                  ..._leaderboard.take(5).map((l) => Padding(
                        padding: const EdgeInsets.symmetric(vertical: 3),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              '#${l['rank']} ${l['learner_name']} (${l['phone_masked']})${l['is_me'] == true ? ' · YOU' : ''}',
                              style: TextStyle(
                                color: l['is_me'] == true ? const Color(0xFF34D399) : Colors.white,
                                fontSize: 11.5,
                                fontWeight: l['is_me'] == true ? FontWeight.w800 : FontWeight.w600,
                              ),
                            ),
                            Text('${l['avg_accuracy'] ?? 0}%', style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 11.5, fontWeight: FontWeight.w800)),
                          ],
                        ),
                      )),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _testoKpiTile(String label, String val, Color c) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
        decoration: BoxDecoration(
          color: const Color(0xFF0A0F1E),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: c.withValues(alpha: 0.3)),
        ),
        child: Column(
          children: [
            Text(label, style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 9)),
            const SizedBox(height: 2),
            Text(val, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: c, fontSize: 11, fontWeight: FontWeight.w900)),
          ],
        ),
      ),
    );
  }
}
