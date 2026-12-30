import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/app_lang_provider.dart';
import '../../../core/env.dart';
import '../data/curriculum365_engine.dart';
import '../data/whole_year_day_plan_engine.dart';
import '../services/tuto_oci_service.dart';
import '../widgets/student_onboarding_dialog.dart';
import '../widgets/tuto_daily_planner_cockpit.dart';
import '../widgets/edu_youtube_player_sheet.dart';
import 'teacho_player_sheet.dart';

class TeachoScreen extends ConsumerStatefulWidget {
  const TeachoScreen({super.key});

  @override
  ConsumerState<TeachoScreen> createState() => _TeachoScreenState();
}

class _TeachoScreenState extends ConsumerState<TeachoScreen> {
  String _activeTab = 'daily_mission'; // 'daily_mission' | 'curriculum_grid' | 'aim_tracks'
  String _activeAmbitionId = 'jr-ias';

  String _selectedCourseId = 'school-std-10';
  String _selectedCourseTitle = 'Class 10th (SSLC) Academic Deck';
  String _registeredAcademicClass = 'class_10';
  String _selectedBoard = 'TNSB';
  String _studentName = 'SuprO Scholar';
  String _studentPhone = '';

  // Family multi-learner & adaptive syllabus template state
  String _activeLearnerKey = 'primary';
  List<Map<String, dynamic>> _familyLearners = [];
  String _activeTermKey = '';
  Map<String, dynamic>? _adaptiveTemplate;
  Map<String, dynamic>? _dailySchedule;
  List<Map<String, dynamic>> _courseResources = [];
  bool _showSyllabusSheet = false;

  int _playerDayNumber = 1;
  Set<int> _completedDays = {};
  int _maxUnlockedDay = 1;
  List<DayPlanSummaryItem> _releasedDays = [];
  bool _isLoadingDays = true;

  String _daySearchQuery = '';
  dynamic _selectedWeek = 'ALL'; // 'ALL' | int

  String get _storageCourseId =>
      _activeLearnerKey == 'primary' ? _selectedCourseId : '$_activeLearnerKey::$_selectedCourseId';

  String _trackKeyFromCourseId(String id) {
    final lower = id.toLowerCase();
    if (lower.contains('lkg')) return 'lkg';
    if (lower.contains('ukg')) return 'ukg';
    final m = RegExp(r'std-(\d+)').firstMatch(lower);
    if (m != null) return 'class_${m.group(1)}';
    if (lower.contains('intl')) return 'intl';
    if (lower.contains('college-engg') || lower.contains('degree-be')) return 'college_engg';
    if (lower.contains('college-ug') || lower.contains('degree-')) return 'college_ug';
    if (lower.contains('neet')) return 'neet';
    if (lower.contains('jee')) return 'jee';
    if (lower.contains('nda') || lower.contains('defense')) return 'nda';
    if (lower.contains('gate')) return 'gate';
    if (lower.contains('cuet')) return 'cuet';
    if (lower.contains('clat')) return 'clat';
    if (lower.contains('tnpsc-group-4') || lower.contains('tnpsc_4')) return 'tnpsc_4';
    if (lower.contains('tnpsc-group-2') || lower.contains('tnpsc_2')) return 'tnpsc_2';
    if (lower.contains('tnpsc')) return 'tnpsc_1';
    if (lower.contains('tnusrb')) return 'tnusrb';
    if (lower.contains('trb') || lower.contains('tet')) return 'trb_tet';
    if (lower.contains('ifs')) return 'ifs';
    if (lower.contains('upsc')) return 'upsc';
    if (lower.contains('mba')) return 'mba';
    if (lower.contains('banking')) return 'banking';
    if (lower.contains('ssc') || lower.contains('rrb')) return 'ssc';
    if (lower.contains('sports')) return 'sports';
    return 'class_10';
  }

  String _courseIdFromTrackKey(String trackKey) {
    final k = trackKey.toLowerCase();
    if (k == 'lkg') return 'school-lkg';
    if (k == 'ukg') return 'school-ukg';
    final m = RegExp(r'^class_(\d+)$').firstMatch(k);
    if (m != null) return 'school-std-${m.group(1)}';
    if (k == 'intl') return 'school-intl';
    if (k == 'college_engg') return 'college-engg-pro';
    if (k == 'college_ug') return 'college-ug-pro';
    if (k == 'neet') return 'exam-neet';
    if (k == 'jee') return 'jee-main-adv';
    if (k == 'nda') return 'nda-defence';
    if (k == 'gate') return 'gate-engg';
    if (k == 'cuet') return 'cuet-ug';
    if (k == 'clat') return 'clat-law';
    if (k == 'tnpsc_4') return 'tnpsc-group-4';
    if (k == 'tnpsc_2') return 'tnpsc-group-2';
    if (k == 'tnpsc_1') return 'tnpsc-group-1';
    if (k == 'tnusrb') return 'tnusrb-si';
    if (k == 'trb_tet') return 'trb-tet';
    if (k == 'ifs') return 'ifs-forest';
    if (k == 'upsc') return 'upsc-cse';
    if (k == 'mba') return 'mba-cat-tancet';
    if (k == 'banking') return 'banking-ibps-sbi';
    if (k == 'ssc') return 'ssc-rrb';
    if (k == 'sports') return 'sports-academy';
    return 'school-std-10';
  }

  @override
  void initState() {
    super.initState();
    _loadInitialState();
  }

  Future<void> _loadInitialState() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final savedCourseId = prefs.getString('tuto_active_course_id');
      final savedAmbition = prefs.getString('tuto_active_ambition_id');
      final savedBoard = prefs.getString('user-board') ?? prefs.getString('school_board');
      final savedName = prefs.getString('user-name') ?? prefs.getString('user_name');
      final savedPhone = prefs.getString('user-phone') ?? prefs.getString('user_phone');
      final savedClass = prefs.getString('student-academic-class') ??
          prefs.getString('tuto_student_registered_class') ??
          (savedCourseId != null && savedCourseId.contains('std-')
              ? 'class_${savedCourseId.split('std-').last}'
              : 'class_10');

      if (savedCourseId != null && savedCourseId.isNotEmpty) {
        _selectedCourseId = savedCourseId;
        _selectedCourseTitle = _getCourseTitle(savedCourseId);
      }
      if (savedAmbition != null && savedAmbition.isNotEmpty) {
        _activeAmbitionId = savedAmbition;
      }
      if (savedBoard != null && savedBoard.isNotEmpty) {
        _selectedBoard = savedBoard;
      }
      if (savedName != null && savedName.isNotEmpty) {
        _studentName = savedName;
      }
      if (savedPhone != null && savedPhone.isNotEmpty) {
        _studentPhone = savedPhone;
      }
      _registeredAcademicClass = savedClass;

      final savedLearnerKey = prefs.getString('tuto_active_learner_key') ?? 'primary';
      _activeLearnerKey = savedLearnerKey;
      final sKey = savedLearnerKey == 'primary' ? _selectedCourseId : '$savedLearnerKey::$_selectedCourseId';

      final doneSet = await getCompletedDaysForCourse(sKey);
      final maxDay = await getMaxUnlockedDay(sKey);

      setState(() {
        _completedDays = doneSet;
        _maxUnlockedDay = maxDay;
        _registeredAcademicClass = savedClass;
        _playerDayNumber = maxDay;
      });

      await _refreshReleasedDays(doneSet);
      _loadAdaptiveTemplate();

      // Skip duplicate onboarding prompt when unified AISOLOGY onboarding already completed
      final onboardingDone = prefs.getString('tuto_student_onboarding_completed');
      final globalOnbDone = prefs.getBool('onboarding_complete') ?? false;
      final roleSaved = (prefs.getString('supro_role_id') ?? '').isNotEmpty;
      if (onboardingDone != 'true' && !globalOnbDone && !roleSaved && mounted) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          _openOnboardingModal();
        });
      }
    } catch (e) {
      print('TeachoScreen._loadInitialState error: $e');
    }
  }

  Future<void> _loadAdaptiveTemplate() async {
    try {
      final track = _trackKeyFromCourseId(_selectedCourseId);
      final data = await TutoOciService.fetchTutoTemplate(
        phone: _studentPhone,
        track: track,
        board: _selectedBoard,
        term: _activeTermKey,
        learnerKey: _activeLearnerKey,
        day: _playerDayNumber,
      );
      if (!mounted || data == null) return;
      final tpl = data['template'] is Map ? Map<String, dynamic>.from(data['template']) : null;
      final sched = data['schedule'] is Map ? Map<String, dynamic>.from(data['schedule']) : null;
      final learners = data['family_learners'] is List
          ? (data['family_learners'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList()
          : _familyLearners;
      final resources = data['course_resources'] is List
          ? (data['course_resources'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList()
          : <Map<String, dynamic>>[];
      final srvUnlock = (sched != null && sched['unlocked_day'] is int)
          ? sched['unlocked_day'] as int
          : _maxUnlockedDay;
      setState(() {
        _adaptiveTemplate = tpl;
        _dailySchedule = sched;
        _familyLearners = learners;
        _courseResources = resources;
        if (srvUnlock > _maxUnlockedDay) _maxUnlockedDay = srvUnlock;
      });
    } catch (_) {}
  }

  Future<void> _openHourCbtInTesto(int dayNum) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('supro_edu_track', _trackKeyFromCourseId(_selectedCourseId));
    await prefs.setString('supro_edu_board', _selectedBoard);
    await prefs.setString('supro_active_learner_key', _activeLearnerKey);
    await prefs.setInt('supro_testo_jump_day', dayNum);
    if (mounted) context.go('/testo');
  }

  Future<void> _switchBoard(String board) async {
    setState(() {
      _selectedBoard = board;
      _activeTermKey = '';
    });
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('user-board', board);
    await prefs.setString('school_board', board);
    await _refreshReleasedDays(_completedDays);
    _loadAdaptiveTemplate();
  }

  Future<void> _switchFamilyLearner(Map<String, dynamic> learner) async {
    final lKey = (learner['learner_key'] ?? 'primary').toString();
    final track = (learner['track_key'] ?? 'class_10').toString();
    final board = (learner['school_board'] ?? 'TNSB').toString();
    final cId = _courseIdFromTrackKey(track);
    final cTitle = _getCourseTitle(cId);

    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('tuto_active_learner_key', lKey);
    await prefs.setString('tuto_active_course_id', cId);
    await prefs.setString('user-board', board);

    if (_studentPhone.length >= 10) {
      await TutoOciService.switchFamilyLearner(phone: _studentPhone, learnerKey: lKey);
    }

    final sKey = lKey == 'primary' ? cId : '$lKey::$cId';
    final doneSet = await getCompletedDaysForCourse(sKey);
    final maxLocal = await getMaxUnlockedDay(sKey);
    final srvUnlock = learner['unlocked_day'] is int ? learner['unlocked_day'] as int : 1;
    final unlocked = srvUnlock > maxLocal ? srvUnlock : maxLocal;

    if (!mounted) return;
    setState(() {
      _activeLearnerKey = lKey;
      _selectedCourseId = cId;
      _selectedCourseTitle = cTitle;
      _registeredAcademicClass = track;
      _selectedBoard = board;
      _activeTermKey = (learner['exam_term'] ?? '') == 'auto' ? '' : (learner['exam_term'] ?? '').toString();
      _completedDays = doneSet;
      _maxUnlockedDay = unlocked;
      _playerDayNumber = unlocked;
    });
    await _refreshReleasedDays(doneSet);
    _loadAdaptiveTemplate();
  }

  void _openAddFamilyLearnerSheet() {
    final nameCtrl = TextEditingController();
    String pickedTrack = 'lkg';
    String pickedBoard = _selectedBoard;

    final trackChoices = [
      {'k': 'lkg', 'l': 'LKG Foundation'},
      {'k': 'ukg', 'l': 'UKG Mastery'},
      {'k': 'class_1', 'l': '1st Standard'},
      {'k': 'class_5', 'l': '5th Standard'},
      {'k': 'class_8', 'l': '8th Standard'},
      {'k': 'class_10', 'l': '10th Board (SSLC / CBSE)'},
      {'k': 'class_12', 'l': '12th Board (+2 HSC)'},
      {'k': 'college_ug', 'l': 'College UG Degree'},
      {'k': 'college_engg', 'l': 'College Engg (B.E / B.Tech)'},
      {'k': 'neet', 'l': 'NEET UG Medical'},
      {'k': 'jee', 'l': 'JEE Main & Adv'},
      {'k': 'tnpsc_4', 'l': 'TNPSC Group 4 & VAO'},
      {'k': 'tnpsc_2', 'l': 'TNPSC Group 2 & 2A'},
      {'k': 'tnpsc_1', 'l': 'TNPSC Group 1'},
      {'k': 'tnusrb', 'l': 'TNUSRB Police SI / PC'},
      {'k': 'trb_tet', 'l': 'TRB & TNTET'},
      {'k': 'upsc', 'l': 'UPSC CSE (IAS / IPS)'},
      {'k': 'banking', 'l': 'Banking / SSC / RRB'},
    ];

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF0F172A),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) => Padding(
          padding: EdgeInsets.fromLTRB(16, 16, 16, MediaQuery.of(ctx).viewInsets.bottom + 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Add Family Learner / Child', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w900, color: Colors.white)),
              const SizedBox(height: 4),
              const Text('Each learner gets an independent 365×8 roadmap with strict Day N→N+1 locking.', style: TextStyle(fontSize: 11, color: Color(0xFF94A3B8))),
              const SizedBox(height: 12),
              TextField(
                controller: nameCtrl,
                style: const TextStyle(color: Colors.white, fontSize: 13),
                decoration: InputDecoration(
                  labelText: 'Learner Name (e.g. Kavya - LKG, Arjun - 10th)',
                  labelStyle: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                  filled: true,
                  fillColor: const Color(0xFF1E293B),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                ),
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<String>(
                value: pickedTrack,
                dropdownColor: const Color(0xFF1E293B),
                style: const TextStyle(color: Colors.white, fontSize: 13),
                decoration: InputDecoration(
                  labelText: 'Curriculum / Exam Level',
                  labelStyle: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
                  filled: true,
                  fillColor: const Color(0xFF1E293B),
                  border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                ),
                items: trackChoices.map((t) => DropdownMenuItem(value: t['k'], child: Text(t['l']!))).toList(),
                onChanged: (v) => setSheetState(() => pickedTrack = v ?? 'lkg'),
              ),
              const SizedBox(height: 10),
              Row(
                children: ['TNSB', 'CBSE', 'INTL'].map((b) {
                  final sel = pickedBoard == b;
                  return Expanded(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 3),
                      child: ChoiceChip(
                        label: Text(b, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: sel ? const Color(0xFF070C18) : Colors.white)),
                        selected: sel,
                        selectedColor: const Color(0xFF00D084),
                        backgroundColor: const Color(0xFF1E293B),
                        onSelected: (_) => setSheetState(() => pickedBoard = b),
                      ),
                    ),
                  );
                }).toList(),
              ),
              const SizedBox(height: 14),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF00D084), foregroundColor: const Color(0xFF070C18), padding: const EdgeInsets.symmetric(vertical: 12)),
                  onPressed: () async {
                    final nm = nameCtrl.text.trim();
                    if (nm.isEmpty) return;
                    Navigator.pop(ctx);
                    if (_studentPhone.length >= 10) {
                      final res = await TutoOciService.upsertFamilyLearner(
                        phone: _studentPhone,
                        learnerName: nm,
                        trackKey: pickedTrack,
                        schoolBoard: pickedBoard,
                        setActive: true,
                      );
                      if (res?['learners'] is List) {
                        final list = (res!['learners'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
                        final actKey = (res['active_learner_key'] ?? '').toString();
                        final match = list.firstWhere((e) => e['learner_key'] == actKey, orElse: () => list.last);
                        _familyLearners = list;
                        await _switchFamilyLearner(match);
                        return;
                      }
                    }
                    final localLearner = {
                      'learner_key': 'child_${DateTime.now().millisecondsSinceEpoch}',
                      'learner_name': nm,
                      'track_key': pickedTrack,
                      'school_board': pickedBoard,
                      'unlocked_day': 1,
                    };
                    setState(() => _familyLearners = [..._familyLearners, localLearner]);
                    await _switchFamilyLearner(localLearner);
                  },
                  child: const Text('Save & Switch to Learner', style: TextStyle(fontWeight: FontWeight.w900)),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  String _getCourseTitle(String courseId) {
    if (courseId.contains('lkg')) return 'LKG (Lower KG) Foundation Deck';
    if (courseId.contains('ukg')) return 'UKG (Upper KG) Mastery Deck';
    final m = RegExp(r'std-(\d+)').firstMatch(courseId);
    if (m != null) return 'Class ${m.group(1)} Academic Deck';
    if (courseId.contains('intl')) return 'International School (ICSE / IB)';
    if (courseId.contains('college-engg')) return 'College Engineering (B.E / B.Tech)';
    if (courseId.contains('college-ug')) return 'College UG (B.Sc / B.Com / B.A)';
    if (courseId.contains('neet')) return 'NEET-UG Medical Master Deck';
    if (courseId.contains('jee')) return 'JEE Main & Advanced Deck';
    if (courseId.contains('gate')) return 'GATE Engineering / PSU Deck';
    if (courseId.contains('cuet')) return 'CUET Central Univ Deck';
    if (courseId.contains('clat')) return 'CLAT Law Entrance Deck';
    if (courseId.contains('nda')) return 'NDA & NA Defence Deck';
    if (courseId.contains('tnpsc-group-4')) return 'TNPSC Group 4 & VAO Deck';
    if (courseId.contains('tnpsc-group-2')) return 'TNPSC Group 2 & 2A Deck';
    if (courseId.contains('tnpsc')) return 'TNPSC Group 1 (DC / DSP) Deck';
    if (courseId.contains('tnusrb')) return 'TNUSRB Police SI / PC Deck';
    if (courseId.contains('trb')) return 'TRB & TNTET Teacher Deck';
    if (courseId.contains('upsc')) return 'UPSC CSE (IAS / IPS) Deck';
    if (courseId.contains('ifs')) return 'UPSC IFS Forest Deck';
    if (courseId.contains('mba')) return 'MBA (CAT / TANCET) Deck';
    if (courseId.contains('banking')) return 'Banking (IBPS / SBI / RBI) Deck';
    if (courseId.contains('ssc')) return 'SSC CGL / CHSL / RRB Deck';
    if (courseId.contains('sports')) return 'SAI Sports Academy Deck';
    return 'Comprehensive 365 Academic Deck';
  }

  Future<void> _refreshReleasedDays(Set<int> doneSet) async {
    setState(() => _isLoadingDays = true);
    try {
      final list = await getReleasedDaySummariesForCourse(
        courseId: _selectedCourseId,
        courseTitle: _selectedCourseTitle,
        schoolBoard: _selectedBoard,
        completedDaySet: doneSet,
      );
      if (mounted) {
        setState(() {
          _releasedDays = list;
          _isLoadingDays = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _isLoadingDays = false);
    }
  }

  Future<void> _handleSelectAmbition(String ambitionId) async {
    setState(() => _activeAmbitionId = ambitionId);
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('tuto_active_ambition_id', ambitionId);
  }

  Future<void> _handleToggleDone(int dayNum) async {
    final isDone = await toggleDayCompletion(_storageCourseId, dayNum);
    final next = Set<int>.from(_completedDays);
    if (isDone) {
      next.add(dayNum);
    } else {
      next.remove(dayNum);
    }
    final maxDay = await getMaxUnlockedDay(_storageCourseId);
    setState(() {
      _completedDays = next;
      _maxUnlockedDay = maxDay;
    });
    if (isDone && _studentPhone.length >= 10) {
      final base = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
      http.post(
        Uri.parse('$base/api/edu/activity'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'phone': _studentPhone, 'minutes': 30, 'lessons': 1, 'xp': 40}),
      ).timeout(const Duration(seconds: 6)).catchError((_) => http.Response('', 500));
    }
    await _refreshReleasedDays(next);
  }

  void _openOnboardingModal() {
    StudentOnboardingDialog.show(
      context,
      initialName: _studentName,
      userPhone: _studentPhone,
      onComplete: (courseId, board, ambitionId, name) async {
        final prefs = await SharedPreferences.getInstance();
        final savedClass = prefs.getString('student-academic-class') ??
            prefs.getString('tuto_student_registered_class') ??
            (courseId.contains('std-') ? 'class_${courseId.split('std-').last}' : 'class_10');
        setState(() {
          _selectedCourseId = courseId;
          _selectedCourseTitle = _getCourseTitle(courseId);
          _selectedBoard = board;
          _activeAmbitionId = ambitionId;
          _studentName = name;
          _registeredAcademicClass = savedClass;
        });
        final sKey = _activeLearnerKey == 'primary' ? courseId : '$_activeLearnerKey::$courseId';
        final doneSet = await getCompletedDaysForCourse(sKey);
        final maxDay = await getMaxUnlockedDay(sKey);
        setState(() {
          _maxUnlockedDay = maxDay;
          _completedDays = doneSet;
        });
        _refreshReleasedDays(doneSet);
        _loadAdaptiveTemplate();
      },
    );
  }

  void _openCoursePicker() {
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF0F172A),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) {
        final options = [
          {'id': 'school-lkg', 'title': '🧒 LKG Foundation (Pre-Primary)'},
          {'id': 'school-ukg', 'title': '🧒 UKG Mastery (Pre-Primary)'},
          {'id': 'school-std-1', 'title': '🎒 1st Standard (Class 1)'},
          {'id': 'school-std-2', 'title': '🎒 2nd Standard (Class 2)'},
          {'id': 'school-std-3', 'title': '🎒 3rd Standard (Class 3)'},
          {'id': 'school-std-4', 'title': '🎒 4th Standard (Class 4)'},
          {'id': 'school-std-5', 'title': '🎒 5th Standard (Class 5)'},
          {'id': 'school-std-6', 'title': '📘 6th Standard (Class 6)'},
          {'id': 'school-std-7', 'title': '📘 7th Standard (Class 7)'},
          {'id': 'school-std-8', 'title': '📘 8th Standard (NTSE / NMMS)'},
          {'id': 'school-std-9', 'title': '📘 9th Standard (Class 9)'},
          {'id': 'school-std-10', 'title': '🏅 10th Board (SSLC / CBSE)'},
          {'id': 'school-std-11', 'title': '📗 11th (+1 Higher Secondary)'},
          {'id': 'school-std-12', 'title': '🏆 12th Board (+2 HSC / CBSE)'},
          {'id': 'school-intl', 'title': '🌍 International School (ICSE / IB)'},
          {'id': 'college-ug-pro', 'title': '🎓 College UG Semesters (B.Sc / B.Com / B.A)'},
          {'id': 'college-engg-pro', 'title': '⚙️ College Engg Semesters (B.E / B.Tech)'},
          {'id': 'exam-neet', 'title': '🩺 NEET-UG Medical (/720)'},
          {'id': 'jee-main-adv', 'title': '⚡ JEE Main & Advanced'},
          {'id': 'nda-defence', 'title': '🎖️ NDA & NA Defence Entrance'},
          {'id': 'gate-engg', 'title': '🔧 GATE Engineering & PSU'},
          {'id': 'cuet-ug', 'title': '🏛️ CUET Central Universities'},
          {'id': 'clat-law', 'title': '⚖️ CLAT National Law Entrance'},
          {'id': 'tnpsc-group-4', 'title': '📜 TNPSC Group 4 & VAO (Part A/B/C)'},
          {'id': 'tnpsc-group-2', 'title': '📜 TNPSC Group 2 & 2A'},
          {'id': 'tnpsc-group-1', 'title': '🏛️ TNPSC Group 1 (DC / DSP)'},
          {'id': 'tnusrb-si', 'title': '🚓 TNUSRB Police SI & Constable'},
          {'id': 'trb-tet', 'title': '👩‍🏫 TRB & TNTET Teacher Recruitment'},
          {'id': 'upsc-cse', 'title': '🏛️ UPSC CSE (IAS / IPS / IRS)'},
          {'id': 'ifs-forest', 'title': '🌲 UPSC IFS (Indian Forest Service)'},
          {'id': 'banking-ibps-sbi', 'title': '🏦 Banking (IBPS PO / SBI / RBI)'},
          {'id': 'ssc-rrb', 'title': '🚂 SSC CGL / CHSL & RRB Railways'},
          {'id': 'mba-cat-tancet', 'title': '💼 MBA Entrance (CAT / TANCET)'},
          {'id': 'sports-academy', 'title': '🏃 SAI Sports Academy Track'},
        ];

        return Container(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Select Level / Exam (LKG → Career)', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w900, color: Colors.white)),
              const SizedBox(height: 12),
              Expanded(
                child: ListView.builder(
                  shrinkWrap: true,
                  itemCount: options.length,
                  itemBuilder: (c, i) {
                    final item = options[i];
                    final isSel = _selectedCourseId == item['id'];
                    return Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      decoration: BoxDecoration(
                        color: isSel ? const Color(0xFF00D084).withOpacity(0.1) : const Color(0xFF1E293B),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: isSel ? const Color(0xFF00D084) : Colors.transparent),
                      ),
                      child: ListTile(
                        dense: true,
                        title: Text(item['title']!, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: isSel ? const Color(0xFF00D084) : Colors.white)),
                        trailing: isSel ? const Icon(LucideIcons.checkCircle2, color: Color(0xFF00D084), size: 18) : null,
                        onTap: () async {
                          Navigator.pop(ctx);
                          final newId = item['id']!;
                          final track = _trackKeyFromCourseId(newId);
                          final prefs = await SharedPreferences.getInstance();
                          await prefs.setString('tuto_active_course_id', newId);
                          await prefs.setString('student-academic-class', track);
                          final sKey = _activeLearnerKey == 'primary' ? newId : '$_activeLearnerKey::$newId';
                          final doneSet = await getCompletedDaysForCourse(sKey);
                          final maxDay = await getMaxUnlockedDay(sKey);
                          setState(() {
                            _selectedCourseId = newId;
                            _selectedCourseTitle = _getCourseTitle(newId);
                            _registeredAcademicClass = track;
                            _activeTermKey = '';
                            _completedDays = doneSet;
                            _maxUnlockedDay = maxDay;
                            _playerDayNumber = maxDay;
                          });
                          await _refreshReleasedDays(doneSet);
                          _loadAdaptiveTemplate();
                        },
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Future<void> _completeAndSyncDayUnlock(int dayNum, {bool explicitUnlock = false}) async {
    await _handleToggleDone(dayNum);
    if (_studentPhone.isNotEmpty) {
      await TutoOciService.completeHourlySession(
        phone: _studentPhone,
        courseId: _selectedCourseId,
        dayNumber: dayNum,
        sessionNumber: 1,
        learnerKey: _activeLearnerKey,
      );
      final cal = await TutoOciService.unlockNextDay(
        phone: _studentPhone,
        courseId: _selectedCourseId,
        dayNumber: dayNum,
        forceSkip: explicitUnlock,
        learnerKey: _activeLearnerKey,
      );
      final nextUnlocked = cal?['unlocked_day'] is int ? cal!['unlocked_day'] as int : dayNum + 1;
      if (mounted && (cal?['unlocked_next'] == true || explicitUnlock) && nextUnlocked > _maxUnlockedDay) {
        setState(() {
          _maxUnlockedDay = nextUnlocked.clamp(1, 365);
        });
      }
    }
  }

  void _openDayPlayer(int dayNum) {
    final isLocked = dayNum > _maxUnlockedDay && !_completedDays.contains(dayNum);
    if (isLocked) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          backgroundColor: const Color(0xFFF59E0B),
          content: Text('🔒 Day $dayNum is locked. Complete Day $_maxUnlockedDay daily work first!'),
        ),
      );
      return;
    }
    TeachoPlayerSheet.show(
      context,
      courseId: _selectedCourseId,
      courseTitle: _selectedCourseTitle,
      dayNumber: dayNum,
      topicTitle: 'Day $dayNum Structured Lesson',
      subject: 'Core Academic',
      onComplete: (xp) {
        _completeAndSyncDayUnlock(dayNum, explicitUnlock: true);
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final bool isTa = ref.watch(appLangProvider) == 'ta';
    final currentAmbition = AMBITION_CURRICULA[_activeAmbitionId] ?? AMBITION_CURRICULA['jr-ias']!;
    final releasedTotal = _releasedDays.length;
    final completedCount = _releasedDays.where((d) => _completedDays.contains(d.dayNumber)).length;
    final progressPercent = releasedTotal > 0 ? ((completedCount / releasedTotal) * 100).clamp(0, 100).toInt() : 0;

    return Scaffold(
      backgroundColor: const Color(0xFF070C18),
      body: SafeArea(
        child: Column(
          children: [
            // ─── 1. TOP BRAND BAR ───
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
              color: const Color(0xFF0E172A),
              child: Column(
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Row(
                        children: [
                          InkWell(
                            onTap: () {
                              if (context.canPop()) {
                                context.pop();
                              } else {
                                context.go('/home');
                              }
                            },
                            borderRadius: BorderRadius.circular(14),
                            child: Container(
                              margin: const EdgeInsets.only(right: 8),
                              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                              decoration: BoxDecoration(
                                color: const Color(0xFF1E293B),
                                borderRadius: BorderRadius.circular(14),
                                border: const Border(
                                  top: BorderSide(color: Color(0xFF334155), width: 1.5),
                                  left: BorderSide(color: Color(0xFF334155), width: 1.5),
                                  right: BorderSide(color: Color(0xFF334155), width: 1.5),
                                  bottom: BorderSide(color: Color(0xFF0F172A), width: 3.0),
                                ),
                                boxShadow: [
                                  BoxShadow(
                                    color: Colors.black.withOpacity(0.35),
                                    offset: const Offset(0, 2),
                                    blurRadius: 3,
                                  ),
                                ],
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: const [
                                  Icon(LucideIcons.arrowLeft, size: 14, color: Color(0xFFF8FAFC)),
                                  SizedBox(width: 4),
                                  Text(
                                    'Modules',
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w800,
                                      color: Color(0xFFF8FAFC),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                          Container(
                            width: 36,
                            height: 36,
                            decoration: BoxDecoration(
                              color: const Color(0xFF00D084).withOpacity(0.15),
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(color: const Color(0xFF00D084).withOpacity(0.5)),
                            ),
                            child: const Icon(LucideIcons.graduationCap, size: 20, color: Color(0xFF00D084)),
                          ),
                          const SizedBox(width: 8),
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  const Text('TutO', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: Colors.white, letterSpacing: -0.5)),
                                  const SizedBox(width: 6),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                    decoration: BoxDecoration(color: const Color(0xFF00D084).withOpacity(0.2), borderRadius: BorderRadius.circular(4)),
                                    child: Text(isTa ? '365×8 திட்டம்' : '365×8 ADAPTIVE', style: const TextStyle(fontSize: 8, fontWeight: FontWeight.w900, color: Color(0xFF00D084))),
                                  ),
                                ],
                              ),
                              Text(isTa ? 'LKG முதல் அரசுத் தேர்வு வரை' : 'LKG to Career · Board & Exam Sync', style: const TextStyle(fontSize: 10, color: Color(0xFF94A3B8), fontWeight: FontWeight.w600)),
                            ],
                          ),
                        ],
                      ),
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          InkWell(
                            onTap: _openAddFamilyLearnerSheet,
                            borderRadius: BorderRadius.circular(8),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                              decoration: BoxDecoration(
                                color: const Color(0xFF00D084).withOpacity(0.16),
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(color: const Color(0xFF00D084).withOpacity(0.45)),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Icon(LucideIcons.userPlus, size: 12, color: Color(0xFF00D084)),
                                  const SizedBox(width: 4),
                                  Text(isTa ? '+ சேர்' : '+ Child', style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w900, color: Color(0xFF00D084))),
                                ],
                              ),
                            ),
                          ),
                          const SizedBox(width: 6),
                          ElevatedButton.icon(
                            onPressed: () => context.push('/tuto_admin'),
                            icon: const Icon(LucideIcons.shieldCheck, size: 12, color: Color(0xFF38BDF8)),
                            label: const Text('Admin', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Color(0xFF38BDF8))),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF131F37),
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8), side: BorderSide(color: const Color(0xFF38BDF8).withOpacity(0.4))),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),

                  // ─── 1.5 FAMILY LEARNERS & BOARD SWITCHER BAR ───
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: [
                        ...(_familyLearners.isNotEmpty
                            ? _familyLearners
                            : [
                                {'learner_key': 'primary', 'learner_name': 'Primary', 'track_key': _trackKeyFromCourseId(_selectedCourseId), 'school_board': _selectedBoard, 'unlocked_day': _maxUnlockedDay}
                              ]).map((l) {
                          final lKey = (l['learner_key'] ?? 'primary').toString();
                          final isAct = lKey == _activeLearnerKey;
                          return Padding(
                            padding: const EdgeInsets.only(right: 6),
                            child: InkWell(
                              onTap: () => _switchFamilyLearner(l),
                              borderRadius: BorderRadius.circular(14),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                                decoration: BoxDecoration(
                                  color: isAct ? const Color(0xFF00D084) : const Color(0xFF131F37),
                                  borderRadius: BorderRadius.circular(14),
                                  border: Border.all(color: isAct ? const Color(0xFF00D084) : const Color(0xFF334155)),
                                ),
                                child: Text(
                                  '${lKey == 'primary' ? '👤' : '🎓'} ${l['learner_name']} · ${l['track_key'].toString().toUpperCase()} · D${l['unlocked_day'] ?? 1}',
                                  style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: isAct ? const Color(0xFF070C18) : const Color(0xFFE2E8F0)),
                                ),
                              ),
                            ),
                          );
                        }),
                        ...['TNSB', 'CBSE', 'INTL'].map((b) {
                          final isB = _selectedBoard.toUpperCase() == b;
                          return Padding(
                            padding: const EdgeInsets.only(right: 4),
                            child: InkWell(
                              onTap: () => _switchBoard(b),
                              borderRadius: BorderRadius.circular(10),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                                decoration: BoxDecoration(
                                  color: isB ? const Color(0xFF38BDF8).withOpacity(0.22) : const Color(0xFF131F37),
                                  borderRadius: BorderRadius.circular(10),
                                  border: Border.all(color: isB ? const Color(0xFF38BDF8) : const Color(0xFF334155)),
                                ),
                                child: Text(b, style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.w900, color: isB ? const Color(0xFF38BDF8) : const Color(0xFF94A3B8))),
                              ),
                            ),
                          );
                        }),
                      ],
                    ),
                  ),
                  const SizedBox(height: 8),

                  // ─── 2. ACTIVE PURCHASED COURSE CARD & SWITCH BUTTON ───
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: const Color(0xFF131F37),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFF1E293B)),
                    ),
                    child: Column(
                      children: [
                        Row(
                          children: [
                            Container(
                              width: 32,
                              height: 32,
                              decoration: BoxDecoration(
                                color: const Color(0xFF00D084).withOpacity(0.15),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: const Icon(LucideIcons.layers, size: 16, color: Color(0xFF00D084)),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Text('ENROLLED COURSE', style: TextStyle(fontSize: 8, fontWeight: FontWeight.w800, color: Color(0xFF00D084), letterSpacing: 0.5)),
                                  Text(_selectedCourseTitle, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w900, color: Colors.white)),
                                  const SizedBox(height: 3),
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1.5),
                                    decoration: BoxDecoration(
                                      color: const Color(0xFF38BDF8).withOpacity(0.15),
                                      borderRadius: BorderRadius.circular(4),
                                      border: Border.all(color: const Color(0xFF38BDF8).withOpacity(0.3)),
                                    ),
                                    child: Text(
                                      '🎒 ${_registeredAcademicClass.replaceAll('_', ' ').toUpperCase()} • $_selectedBoard',
                                      style: const TextStyle(fontSize: 8.5, fontWeight: FontWeight.w800, color: Color(0xFF38BDF8)),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            InkWell(
                              onTap: _openOnboardingModal,
                              borderRadius: BorderRadius.circular(6),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 5),
                                decoration: BoxDecoration(
                                  color: const Color(0xFF38BDF8).withOpacity(0.15),
                                  borderRadius: BorderRadius.circular(6),
                                  border: Border.all(color: const Color(0xFF38BDF8).withOpacity(0.35)),
                                ),
                                child: Row(
                                  children: const [
                                    Icon(LucideIcons.target, size: 11, color: Color(0xFF38BDF8)),
                                    SizedBox(width: 3),
                                    Text('Goals & Class', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Color(0xFF38BDF8))),
                                  ],
                                ),
                              ),
                            ),
                            const SizedBox(width: 6),
                            ElevatedButton(
                              onPressed: _openCoursePicker,
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFF00D084),
                                foregroundColor: const Color(0xFF070C18),
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(6)),
                              ),
                              child: Row(
                                children: const [
                                  Text('Change', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w900)),
                                  SizedBox(width: 2),
                                  Icon(LucideIcons.arrowRight, size: 11),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),

                        // Progress Bar & Stats
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text('$completedCount of $releasedTotal Days Done ($progressPercent%)', style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: Color(0xFF94A3B8))),
                            Text('Unlocked: Day $_maxUnlockedDay', style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: Color(0xFFFBBF24))),
                          ],
                        ),
                        const SizedBox(height: 6),
                        LinearProgressIndicator(
                          value: releasedTotal > 0 ? (completedCount / releasedTotal).clamp(0.0, 1.0) : 0,
                          backgroundColor: const Color(0xFF1E293B),
                          valueColor: const AlwaysStoppedAnimation<Color>(Color(0xFF00D084)),
                          minHeight: 5,
                          borderRadius: BorderRadius.circular(3),
                        ),
                        if (_adaptiveTemplate != null) ...[
                          const SizedBox(height: 8),
                          SingleChildScrollView(
                            scrollDirection: Axis.horizontal,
                            child: Row(
                              children: [
                                InkWell(
                                  onTap: () => setState(() => _showSyllabusSheet = !_showSyllabusSheet),
                                  borderRadius: BorderRadius.circular(8),
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                    decoration: BoxDecoration(
                                      color: const Color(0xFF1E1B4B),
                                      borderRadius: BorderRadius.circular(8),
                                      border: Border.all(color: const Color(0xFF818CF8).withOpacity(0.5)),
                                    ),
                                    child: Text(
                                      isTa
                                          ? (_showSyllabusSheet ? '📘 பாடத்திட்டம் ▲' : '📘 பாடத்திட்டம் ▼')
                                          : (_showSyllabusSheet ? '📘 Syllabus Blueprint ▲' : '📘 Syllabus Blueprint ▼'),
                                      style: const TextStyle(fontSize: 9.5, fontWeight: FontWeight.w800, color: Color(0xFFA5B4FC)),
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 6),
                                ...((_adaptiveTemplate!['term_options'] as List?) ?? []).map((t) {
                                  final tKey = (t['key'] ?? '').toString();
                                  final actKey = (_adaptiveTemplate!['active_term'] is Map ? _adaptiveTemplate!['active_term']['key'] : '').toString();
                                  final isT = tKey == actKey;
                                  final label = isTa && t['label_ta'] != null ? t['label_ta'].toString() : t['label'].toString();
                                  return Padding(
                                    padding: const EdgeInsets.only(right: 5),
                                    child: InkWell(
                                      onTap: () {
                                        final startD = (t['start_day'] is int ? t['start_day'] as int : 1).clamp(1, _maxUnlockedDay);
                                        setState(() {
                                          _activeTermKey = tKey;
                                          _playerDayNumber = startD;
                                        });
                                        _loadAdaptiveTemplate();
                                      },
                                      borderRadius: BorderRadius.circular(8),
                                      child: Container(
                                        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 4),
                                        decoration: BoxDecoration(
                                          color: isT ? const Color(0xFF38BDF8).withOpacity(0.2) : const Color(0xFF0F172A),
                                          borderRadius: BorderRadius.circular(8),
                                          border: Border.all(color: isT ? const Color(0xFF38BDF8) : const Color(0xFF334155)),
                                        ),
                                        child: Text('$label (D${t['start_day']}–${t['end_day']})', style: TextStyle(fontSize: 9, fontWeight: FontWeight.w700, color: isT ? const Color(0xFF38BDF8) : const Color(0xFF94A3B8))),
                                      ),
                                    ),
                                  );
                                }),
                              ],
                            ),
                          ),
                          if (_showSyllabusSheet) ...[
                            const SizedBox(height: 8),
                            Container(
                              width: double.infinity,
                              padding: const EdgeInsets.all(8),
                              decoration: BoxDecoration(color: const Color(0xFF0F172A), borderRadius: BorderRadius.circular(8), border: Border.all(color: const Color(0xFF334155))),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  if (_adaptiveTemplate!['exam_pattern'] is Map)
                                    Text(
                                      '⏱️ ${_adaptiveTemplate!['exam_pattern']['duration']} • 📊 ${_adaptiveTemplate!['exam_pattern']['marks']} • ${_adaptiveTemplate!['exam_pattern']['marking']}',
                                      style: const TextStyle(fontSize: 9.5, fontWeight: FontWeight.w700, color: Color(0xFF38BDF8)),
                                    ),
                                  const SizedBox(height: 4),
                                  ...((_adaptiveTemplate!['syllabus_units'] as List?) ?? []).map((u) => Padding(
                                        padding: const EdgeInsets.only(bottom: 4),
                                        child: Text(
                                          '• ${u['code']}: ${isTa && u['title_ta'] != null ? u['title_ta'] : u['title']} (${u['weightage'] ?? ''}) — ${u['key_topics'] is List ? (u['key_topics'] as List).join(', ') : (u['key_topics'] ?? '').toString()}',
                                          style: const TextStyle(fontSize: 9.5, color: Color(0xFFCBD5E1)),
                                        ),
                                      )),
                                ],
                              ),
                            ),
                          ],
                        ],
                      ],
                    ),
                  ),

                  const SizedBox(height: 10),

                  // Visual 365x8 Classroom Guide Strip
                  Container(
                    margin: const EdgeInsets.only(bottom: 10),
                    padding: const EdgeInsets.all(9),
                    decoration: BoxDecoration(
                      color: const Color(0xFF0F172A),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.35)),
                    ),
                    child: Row(
                      children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(8),
                          child: Image.asset('assets/vis_tuto_study.jpg', width: 88, height: 50, fit: BoxFit.cover),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                isTa ? '📚 365×8 காட்சி வகுப்பறை' : '📚 365×8 Visual Video Study Plan',
                                style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 11.5, fontWeight: FontWeight.w900),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                isTa ? 'Day N பாடங்களை முடித்தால் அடுத்த நாள் தானாகத் திறக்கும்.' : 'Pick student profile above & finish Day N to unlock Day N+1.',
                                maxLines: 2,
                                overflow: TextOverflow.ellipsis,
                                style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 10),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),

                  // ─── 2.2 TACTILE 3D QUICK ACTIONS HERO BAR ───
                  Row(
                    children: [
                      Expanded(
                        child: InkWell(
                          onTap: () {
                            setState(() => _activeTab = 'daily_mission');
                            _openDayPlayer(_playerDayNumber);
                          },
                          borderRadius: BorderRadius.circular(12),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                            decoration: BoxDecoration(
                              color: const Color(0xFF064E3B).withOpacity(0.3),
                              borderRadius: BorderRadius.circular(12),
                              border: const Border(
                                top: BorderSide(color: Color(0x6010B981), width: 1.5),
                                left: BorderSide(color: Color(0x6010B981), width: 1.5),
                                right: BorderSide(color: Color(0x6010B981), width: 1.5),
                                bottom: BorderSide(color: Color(0xFF059669), width: 3.0),
                              ),
                              boxShadow: [
                                BoxShadow(
                                  color: Colors.black.withOpacity(0.2),
                                  offset: const Offset(0, 2),
                                  blurRadius: 3,
                                ),
                              ],
                            ),
                            child: Row(
                              children: [
                                Container(
                                  width: 28,
                                  height: 28,
                                  decoration: BoxDecoration(
                                    color: const Color(0x2510B981),
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  child: const Icon(LucideIcons.play, size: 14, color: Color(0xFF10B981)),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      const Text(
                                        'Start Lesson',
                                        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w900, color: Color(0xFFF8FAFC)),
                                      ),
                                      Text(
                                        'Day $_playerDayNumber • 10 Classes',
                                        style: const TextStyle(fontSize: 9, fontWeight: FontWeight.w600, color: Color(0xFF94A3B8)),
                                      ),
                                    ],
                                  ),
                                ),
                                const Icon(LucideIcons.arrowRight, size: 12, color: Color(0xFF10B981)),
                              ],
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: InkWell(
                          onTap: () => context.go('/testo'),
                          borderRadius: BorderRadius.circular(12),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
                            decoration: BoxDecoration(
                              color: const Color(0xFF075985).withOpacity(0.3),
                              borderRadius: BorderRadius.circular(12),
                              border: const Border(
                                top: BorderSide(color: Color(0x6038BDF8), width: 1.5),
                                left: BorderSide(color: Color(0x6038BDF8), width: 1.5),
                                right: BorderSide(color: Color(0x6038BDF8), width: 1.5),
                                bottom: BorderSide(color: Color(0xFF0284C7), width: 3.0),
                              ),
                              boxShadow: [
                                BoxShadow(
                                  color: Colors.black.withOpacity(0.2),
                                  offset: const Offset(0, 2),
                                  blurRadius: 3,
                                ),
                              ],
                            ),
                            child: Row(
                              children: [
                                Container(
                                  width: 28,
                                  height: 28,
                                  decoration: BoxDecoration(
                                    color: const Color(0x2538BDF8),
                                    borderRadius: BorderRadius.circular(8),
                                  ),
                                  child: const Icon(LucideIcons.zap, size: 14, color: Color(0xFF38BDF8)),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: const [
                                      Text(
                                        '5-Min Mock',
                                        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w900, color: Color(0xFFF8FAFC)),
                                      ),
                                      Text(
                                        'Quick Quiz & XP',
                                        style: TextStyle(fontSize: 9, fontWeight: FontWeight.w600, color: Color(0xFF94A3B8)),
                                      ),
                                    ],
                                  ),
                                ),
                                const Icon(LucideIcons.arrowRight, size: 12, color: Color(0xFF38BDF8)),
                              ],
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),

            // ─── 3. THREE PRIMARY NAVIGATION TABS ───
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              color: const Color(0xFF070C18),
              child: Row(
                children: [
                  _buildPrimaryTab('daily_mission', LucideIcons.flame, "Today's Mission", const Color(0xFFFBBF24)),
                  const SizedBox(width: 6),
                  _buildPrimaryTab('curriculum_grid', LucideIcons.layers, '365 Roadmap', const Color(0xFF38BDF8)),
                  const SizedBox(width: 6),
                  _buildPrimaryTab('aim_tracks', LucideIcons.compass, '⭐ ${currentAmbition.short}', const Color(0xFFA78BFA)),
                ],
              ),
            ),

            // ─── 4. TAB CONTENT ───
            Expanded(
              child: _activeTab == 'daily_mission'
                  ? SingleChildScrollView(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          if (_dailySchedule != null && _dailySchedule!['sessions'] is List && (_dailySchedule!['sessions'] as List).isNotEmpty) ...[
                            _buildCuratedHourlyCardStrip(),
                            const SizedBox(height: 14),
                          ],
                          TutoDailyPlannerCockpit(
                            courseId: _selectedCourseId,
                            courseTitle: _selectedCourseTitle,
                            selectedBoard: _selectedBoard,
                            activeAmbitionId: _activeAmbitionId,
                            registeredAcademicClass: _registeredAcademicClass,
                            onSelectAmbition: _handleSelectAmbition,
                            dayNumber: _playerDayNumber,
                            onChangeDayNumber: (d) {
                              setState(() => _playerDayNumber = d);
                              _loadAdaptiveTemplate();
                            },
                            onOpenCoursePlayer: _openDayPlayer,
                            userPhone: _studentPhone,
                          ),
                        ],
                      ),
                    )
                  : _activeTab == 'aim_tracks'
                      ? _buildAimTracksExplorer()
                      : _buildRoadmapTab(),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _openExternalLink(String rawUrl) async {
    final uri = Uri.tryParse(rawUrl.trim());
    if (uri != null) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  void _showHourAiNotesModal(Map<String, dynamic> s) {
    final aiJson = s['ai_content_json'] is Map ? Map<String, dynamic>.from(s['ai_content_json'] as Map) : null;
    final aiMd = (s['ai_content_markdown'] ?? '').toString();
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF0F172A),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
      builder: (ctx) => DraggableScrollableSheet(
        initialChildSize: 0.72,
        maxChildSize: 0.92,
        minChildSize: 0.45,
        expand: false,
        builder: (_, ctrl) => ListView(
          controller: ctrl,
          padding: const EdgeInsets.all(16),
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('HOUR ${s['session_number']} · ${s['subject'] ?? ''}', style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w900, color: Color(0xFF00D084))),
                      Text((s['topic_title'] ?? '').toString(), style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w900, color: Colors.white)),
                    ],
                  ),
                ),
                IconButton(onPressed: () => Navigator.pop(ctx), icon: const Icon(LucideIcons.x, color: Color(0xFF94A3B8))),
              ],
            ),
            const SizedBox(height: 10),
            if (aiJson != null && (aiJson['overview'] ?? '').toString().isNotEmpty) ...[
              const Text('Overview', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: Color(0xFF38BDF8))),
              const SizedBox(height: 4),
              Text(aiJson['overview'].toString(), style: const TextStyle(fontSize: 12.5, color: Color(0xFFE2E8F0))),
              const SizedBox(height: 10),
            ],
            if (aiJson != null && (aiJson['tamilExplanation'] ?? '').toString().isNotEmpty) ...[
              const Text('தமிழ் விளக்கம்', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: Color(0xFF00D084))),
              const SizedBox(height: 4),
              Text(aiJson['tamilExplanation'].toString(), style: const TextStyle(fontSize: 12.5, color: Color(0xFFE2E8F0))),
              const SizedBox(height: 10),
            ],
            if (aiJson == null && aiMd.isNotEmpty)
              Text(aiMd, style: const TextStyle(fontSize: 12.5, color: Color(0xFFE2E8F0))),
          ],
        ),
      ),
    );
  }

  Widget _buildCuratedHourlyCardStrip() {
    final sessions = (_dailySchedule?['sessions'] as List?) ?? [];
    final isCurated = _dailySchedule?['is_admin_customized'] == true;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: const Color(0xFF0E172A),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: isCurated ? const Color(0xFF00D084).withOpacity(0.45) : Colors.white.withOpacity(0.08)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(LucideIcons.clock, size: 14, color: Color(0xFF00D084)),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  '365×8 Hourly Blueprint · Day ${_dailySchedule?['day_number'] ?? _playerDayNumber}',
                  style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w900, color: Colors.white),
                ),
              ),
              if (isCurated)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
                  decoration: BoxDecoration(color: const Color(0xFF00D084).withOpacity(0.18), borderRadius: BorderRadius.circular(8)),
                  child: const Text('☁️ Curated', style: TextStyle(fontSize: 9, fontWeight: FontWeight.w900, color: Color(0xFF00D084))),
                ),
            ],
          ),
          const SizedBox(height: 8),
          ...sessions.map((raw) {
            final s = Map<String, dynamic>.from(raw as Map);
            final yt = (s['youtube_url'] ?? '').toString().trim();
            final cu = (s['content_url'] ?? '').toString().trim();
            final hasAi = s['has_ai_content'] == true ||
                (s['ai_content_markdown'] ?? '').toString().isNotEmpty ||
                s['ai_content_json'] is Map;
            final tLink = s['testo_link'] is Map ? Map<String, dynamic>.from(s['testo_link'] as Map) : null;
            final tAtt = tLink?['attempt'] is Map ? Map<String, dynamic>.from(tLink!['attempt'] as Map) : null;
            final dayNum = int.tryParse((_dailySchedule?['day_number'] ?? _playerDayNumber).toString()) ?? _playerDayNumber;
            return Container(
              margin: const EdgeInsets.only(bottom: 7),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: const Color(0xFF131F37),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: Colors.white.withOpacity(0.06)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Hour ${s['session_number']} (${s['time_window'] ?? ''}) · ${s['subject'] ?? ''}',
                    style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: Color(0xFF38BDF8)),
                  ),
                  const SizedBox(height: 2),
                  Text((s['topic_title'] ?? '').toString(), style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: Colors.white)),
                  if ((s['micro_note'] ?? '').toString().isNotEmpty) ...[
                    const SizedBox(height: 2),
                    Text((s['micro_note'] ?? '').toString(), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 10.5, color: Color(0xFF94A3B8))),
                  ],
                  if (yt.isNotEmpty || cu.isNotEmpty || hasAi || tLink != null) ...[
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 6,
                      runSpacing: 4,
                      children: [
                        if (yt.isNotEmpty)
                          InkWell(
                            onTap: () => EduYoutubePlayerSheet.show(
                              context,
                              videoUrlOrId: yt,
                              title: (s['topic_title'] ?? s['subject'] ?? 'Focus Lesson').toString(),
                              subject: (s['subject'] ?? '').toString(),
                              hourNumber: int.tryParse((s['session_number'] ?? '1').toString()) ?? 1,
                              dayNumber: dayNum,
                            ),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                              decoration: BoxDecoration(color: const Color(0xFFF43F5E).withOpacity(0.18), borderRadius: BorderRadius.circular(8)),
                              child: const Text('▶ Watch Video', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Color(0xFFFDA4AF))),
                            ),
                          ),
                        if (cu.isNotEmpty)
                          InkWell(
                            onTap: () => _openExternalLink(cu),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                              decoration: BoxDecoration(color: const Color(0xFF38BDF8).withOpacity(0.18), borderRadius: BorderRadius.circular(8)),
                              child: const Text('📄 Content', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Color(0xFF7DD3FC))),
                            ),
                          ),
                        if (hasAi)
                          InkWell(
                            onTap: () => _showHourAiNotesModal(s),
                            child: Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                              decoration: BoxDecoration(color: const Color(0xFF00D084).withOpacity(0.18), borderRadius: BorderRadius.circular(8)),
                              child: const Text('🤖 AI Notes', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Color(0xFF6EE7B7))),
                            ),
                          ),
                        InkWell(
                          onTap: () => _openHourCbtInTesto(dayNum),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                            decoration: BoxDecoration(
                              color: (tAtt != null ? const Color(0xFF10B981) : const Color(0xFFF59E0B)).withOpacity(0.18),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              tAtt != null ? '🏆 CBT ${tAtt['accuracy_pct'] ?? 0}%' : '📝 Hour CBT →',
                              style: TextStyle(fontSize: 10, fontWeight: FontWeight.w900, color: tAtt != null ? const Color(0xFF6EE7B7) : const Color(0xFFFDE68A)),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            );
          }),
          if (_courseResources.isNotEmpty) ...[
            const SizedBox(height: 8),
            const Text('📎 One-Liner PDFs & Shared Resources', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w900, color: Color(0xFFC084FC))),
            const SizedBox(height: 6),
            ..._courseResources.take(5).map((r) {
              final hasPdf = r['study_payload'] != null;
              final src = (r['source_url'] ?? '').toString();
              final pdfUrl = '${AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : "https://api.aisology.win"}/api/testo/resources/${r['id']}/pdf';
              return Container(
                margin: const EdgeInsets.only(bottom: 6),
                padding: const EdgeInsets.all(9),
                decoration: BoxDecoration(
                  color: const Color(0xFF131F37),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xFFA855F7).withOpacity(0.28)),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        (r['title'] ?? 'Study Resource').toString(),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(color: Colors.white, fontSize: 11.5, fontWeight: FontWeight.w700),
                      ),
                    ),
                    if (hasPdf)
                      TextButton(
                        onPressed: () => _openExternalLink(pdfUrl),
                        style: TextButton.styleFrom(minimumSize: Size.zero, padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4)),
                        child: const Text('📄 PDF', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w900, color: Color(0xFF6EE7B7))),
                      ),
                    if (src.isNotEmpty)
                      TextButton(
                        onPressed: () => _openExternalLink(src),
                        style: TextButton.styleFrom(minimumSize: Size.zero, padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4)),
                        child: const Text('🔗 Link', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w900, color: Color(0xFF38BDF8))),
                      ),
                  ],
                ),
              );
            }),
          ],
        ],
      ),
    );
  }

  Widget _buildPrimaryTab(String tabId, IconData icon, String label, Color accentColor) {
    final isAct = _activeTab == tabId;
    return Expanded(
      child: InkWell(
        onTap: () => setState(() => _activeTab = tabId),
        borderRadius: BorderRadius.circular(12),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 9),
          decoration: BoxDecoration(
            color: isAct ? const Color(0xFF00D084) : const Color(0xFF0E172A),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: isAct ? const Color(0xFF00D084) : Colors.white.withOpacity(0.08)),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 13, color: isAct ? const Color(0xFF070C18) : accentColor),
              const SizedBox(width: 4),
              Flexible(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: isAct ? FontWeight.w900 : FontWeight.w800,
                    color: isAct ? const Color(0xFF070C18) : const Color(0xFF94A3B8),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  // ─── TAB 2: 365 ROADMAP TAB ───
  Widget _buildRoadmapTab() {
    final filtered = _releasedDays.where((d) {
      if (_selectedWeek is int && d.weekNumber != _selectedWeek) return false;
      if (_daySearchQuery.isNotEmpty) {
        final q = _daySearchQuery.toLowerCase();
        return d.dayNumber.toString() == q || d.topicTitle.toLowerCase().contains(q) || d.subject.toLowerCase().contains(q);
      }
      return true;
    }).toList();

    return Column(
      children: [
        // Search bar
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 10, 14, 6),
          child: TextField(
            style: const TextStyle(color: Colors.white, fontSize: 12),
            decoration: InputDecoration(
              hintText: 'Search released days (e.g. 1, 5, topic name)...',
              hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 11),
              prefixIcon: const Icon(LucideIcons.search, size: 16, color: Color(0xFF00D084)),
              filled: true,
              fillColor: const Color(0xFF0E172A),
              contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: Color(0xFF1E293B))),
              enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: const BorderSide(color: Color(0xFF1E293B))),
            ),
            onChanged: (txt) => setState(() => _daySearchQuery = txt.trim()),
          ),
        ),

        // 365-Day Official Holidays & Sequential Unlock Banner (Strict sequential day lock)
        Container(
          margin: const EdgeInsets.fromLTRB(14, 4, 14, 6),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            color: const Color(0xFF0E172A),
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: const Color(0xFFF59E0B).withOpacity(0.35)),
          ),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '🔒 365-Day Sequential Plan · Unlocked Day $_maxUnlockedDay',
                      style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: Color(0xFFFBBF24)),
                    ),
                    const Text(
                      'Complete Day N work to unlock Day N+1 · 15 Festivals (1 hr) · Regular 8 hrs/day',
                      style: TextStyle(fontSize: 9.5, color: Color(0xFF94A3B8)),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),

        // Results count
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
          child: Align(
            alignment: Alignment.centerLeft,
            child: Text(
              'Showing ${filtered.length} of 365 Course Days (${TutoOciService.festivalDayMap.length} Official Festivals)',
              style: const TextStyle(fontSize: 10, color: Color(0xFF64748B), fontWeight: FontWeight.w600),
            ),
          ),
        ),

        // List
        Expanded(
          child: _isLoadingDays
              ? const Center(child: CircularProgressIndicator(color: Color(0xFF00D084)))
              : ListView.builder(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                  itemCount: filtered.length,
                  itemBuilder: (ctx, i) {
                    final item = filtered[i];
                    final isDone = _completedDays.contains(item.dayNumber);
                    final festInfo = TutoOciService.festivalDayMap[item.dayNumber];
                    final isLocked = item.dayNumber > _maxUnlockedDay && !isDone;

                    return Container(
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: festInfo != null
                            ? const Color(0xFF1A1508)
                            : (item.isMondayHoliday ? const Color(0xFF09151F) : const Color(0xFF0E172A)),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: isDone
                              ? const Color(0xFF00D084).withOpacity(0.6)
                              : (festInfo != null
                                  ? const Color(0xFFF59E0B).withOpacity(0.55)
                                  : (item.isMondayHoliday ? const Color(0xFF00D084).withOpacity(0.3) : const Color(0xFF1E293B))),
                        ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Row(
                                children: [
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                    decoration: BoxDecoration(
                                      color: isDone ? const Color(0xFF00D084).withOpacity(0.2) : const Color(0xFF38BDF8).withOpacity(0.15),
                                      borderRadius: BorderRadius.circular(6),
                                      border: Border.all(color: isDone ? const Color(0xFF00D084) : const Color(0xFF38BDF8).withOpacity(0.4)),
                                    ),
                                    child: Text('DAY ${item.dayNumber}', style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w900, color: Colors.white)),
                                  ),
                                  const SizedBox(width: 8),
                                  Text(
                                    festInfo != null
                                        ? '🎉 ${festInfo['name']}'
                                        : 'Week ${item.weekNumber} · ${item.dayOfWeekName}',
                                    style: TextStyle(
                                      fontSize: 10,
                                      color: festInfo != null ? const Color(0xFFFBBF24) : const Color(0xFF94A3B8),
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ],
                              ),
                              Row(
                                children: [
                                  if (isLocked)
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                      decoration: BoxDecoration(color: const Color(0xFFF43F5E).withOpacity(0.15), borderRadius: BorderRadius.circular(4)),
                                      child: const Text('🔒 LOCKED', style: TextStyle(fontSize: 8, fontWeight: FontWeight.w900, color: Color(0xFFFDA4AF))),
                                    )
                                  else if (festInfo != null)
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                      decoration: BoxDecoration(color: const Color(0xFFF59E0B).withOpacity(0.18), borderRadius: BorderRadius.circular(4)),
                                      child: const Text('1 HR UNLOCK', style: TextStyle(fontSize: 8, fontWeight: FontWeight.w900, color: Color(0xFFFBBF24))),
                                    )
                                  else if (item.isMondayHoliday)
                                    Container(
                                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                      decoration: BoxDecoration(color: const Color(0xFF00D084).withOpacity(0.15), borderRadius: BorderRadius.circular(4)),
                                      child: const Text('🌿 REVIEW DAY', style: TextStyle(fontSize: 8, fontWeight: FontWeight.w900, color: Color(0xFF00D084))),
                                    )
                                  else
                                    Text('+${item.totalXpReward} XP', style: const TextStyle(fontSize: 9, fontWeight: FontWeight.w800, color: Color(0xFFF59E0B))),
                                  const SizedBox(width: 8),
                                  IconButton(
                                    padding: EdgeInsets.zero,
                                    constraints: const BoxConstraints(),
                                    icon: Icon(
                                      isDone ? LucideIcons.checkCircle2 : (isLocked ? LucideIcons.lock : LucideIcons.circle),
                                      size: 18,
                                      color: isDone ? const Color(0xFF00D084) : (isLocked ? const Color(0xFF64748B) : const Color(0xFF94A3B8)),
                                    ),
                                    onPressed: () => _openDayPlayer(item.dayNumber),
                                  ),
                                ],
                              ),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Text(item.topicTitle, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: Colors.white)),
                          if (item.topicTamilTitle != null) ...[
                            const SizedBox(height: 2),
                            Text(item.topicTamilTitle!, style: const TextStyle(fontSize: 11, color: Color(0xFF94A3B8))),
                          ],
                          const SizedBox(height: 8),

                          // 4 Pillars Row
                          Row(
                            children: [
                              _buildPillarTag(LucideIcons.video, '3 Videos', const Color(0xFF38BDF8)),
                              const SizedBox(width: 6),
                              _buildPillarTag(LucideIcons.fileText, '3 Notes', const Color(0xFFA78BFA)),
                              const SizedBox(width: 6),
                              _buildPillarTag(LucideIcons.award, '5 MCQs', const Color(0xFF10B981)),
                              const SizedBox(width: 6),
                              _buildPillarTag(LucideIcons.smile, 'Yoga', const Color(0xFFF43F5E)),
                            ],
                          ),
                          const SizedBox(height: 8),

                          SizedBox(
                            width: double.infinity,
                            child: ElevatedButton.icon(
                              onPressed: () => _openDayPlayer(item.dayNumber),
                              icon: const Icon(LucideIcons.play, size: 12, color: Color(0xFF070C18)),
                              label: Text(
                                item.isMondayHoliday ? 'Open Monday Review (Day ${item.dayNumber}) 🌿' : 'Start Day ${item.dayNumber} Player ▶️',
                                style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w900, color: Color(0xFF070C18)),
                              ),
                              style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF00D084), padding: const EdgeInsets.symmetric(vertical: 8), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8))),
                            ),
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _buildPillarTag(IconData icon, String text, Color color) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
      decoration: BoxDecoration(color: const Color(0xFF131F37), borderRadius: BorderRadius.circular(4)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 10, color: color),
          const SizedBox(width: 3),
          Text(text, style: const TextStyle(fontSize: 8, fontWeight: FontWeight.w700, color: Color(0xFFCBD5E1))),
        ],
      ),
    );
  }

  // ─── TAB 3: CAREER TRACKS EXPLORER ───
  Widget _buildAimTracksExplorer() {
    return SingleChildScrollView(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: const Color(0xFF1E1B4B),
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: const Color(0xFF6366F1).withOpacity(0.4)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: const [
                Text('⭐ Futuristic Ambitions & Career Tracks', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: Colors.white)),
                SizedBox(height: 4),
                Text('Select your dream profession to personalize all 365 daily lessons, case studies, and practical skills.', style: TextStyle(fontSize: 11, color: Color(0xFFCBD5E1))),
              ],
            ),
          ),
          const SizedBox(height: 12),

          ...AMBITION_CURRICULA.entries.map((entry) {
            final trk = entry.value;
            final isAct = _activeAmbitionId == entry.key;

            return Container(
              margin: const EdgeInsets.only(bottom: 12),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: isAct ? const Color(0xFF1E1B4B) : const Color(0xFF0E172A),
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: isAct ? const Color(0xFFF59E0B) : Colors.white.withOpacity(0.08)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Text(trk.icon, style: const TextStyle(fontSize: 24)),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(trk.title, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: Colors.white)),
                                if (isAct)
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                                    decoration: BoxDecoration(color: const Color(0xFFF59E0B), borderRadius: BorderRadius.circular(4)),
                                    child: const Text('ACTIVE', style: TextStyle(fontSize: 8, fontWeight: FontWeight.w900, color: Color(0xFF0B1120))),
                                  ),
                              ],
                            ),
                            Text(trk.roleTag, style: const TextStyle(fontSize: 10, color: Color(0xFF38BDF8))),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(trk.desc, style: const TextStyle(fontSize: 11, color: Color(0xFFCBD5E1))),
                  const SizedBox(height: 10),

                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton(
                      onPressed: () => _handleSelectAmbition(entry.key),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: isAct ? const Color(0xFF00D084) : const Color(0xFF1E293B),
                        foregroundColor: isAct ? const Color(0xFF070C18) : Colors.white,
                        padding: const EdgeInsets.symmetric(vertical: 10),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      ),
                      child: Text(
                        isAct ? '✓ Currently Enrolled in 365 Plan' : 'Switch to this Career Aim →',
                        style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800),
                      ),
                    ),
                  ),
                ],
              ),
            );
          }).toList(),
        ],
      ),
    );
  }
}
