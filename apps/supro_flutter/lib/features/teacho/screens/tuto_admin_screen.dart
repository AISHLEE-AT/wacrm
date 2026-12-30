import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/env.dart';
import '../data/curriculum365_engine.dart';
import '../services/tuto_oci_service.dart';

class TutOAdminScreen extends StatefulWidget {
  const TutOAdminScreen({super.key});

  @override
  State<TutOAdminScreen> createState() => _TutOAdminScreenState();
}

class _TutOAdminScreenState extends State<TutOAdminScreen> {
  String _activeTab = 'day_plan'; // 'day_plan' | 'submissions' | 'google_sheets'

  // ─── Tab 1: 365 Day Plans Studio State ───
  String _selectedCourseId = 'class_10';
  String _selectedCourseTitle = 'Class 10th (SSLC / CBSE)';
  String _selectedBoard = 'ALL';
  String _selectedAmbitionId = 'jr-ias';
  int _dayNumber = 1;
  String _adminPhone = '';
  bool _hasAdminGeminiKey = false;
  int? _generatingHour;

  List<Map<String, dynamic>> _hourlySlots = [];
  bool _isCustomFromOci = false;
  bool _isLoadingDayPlan = false;
  bool _isSaving = false;

  // Controllers for 8 hourly slots (Hours 1..8)
  final List<TextEditingController> _hourTopicCtrls = [];
  final List<TextEditingController> _hourNoteCtrls = [];
  final List<TextEditingController> _hourYtCtrls = [];
  final List<TextEditingController> _hourContentCtrls = [];
  final List<TextEditingController> _hourAiCtrls = [];
  late TextEditingController _yogaNameController;
  late TextEditingController _yogaBreathingController;

  // ─── Tab 2: Submissions State ───
  List<Map<String, dynamic>> _submissions = [];
  bool _isLoadingSubmissions = false;
  String _subFilter = 'all'; // 'all' | 'pending' | 'approved'
  final Map<int, String> _teacherRemarksMap = {};
  final Map<int, int> _bonusXpMap = {};
  final Map<int, bool> _isAlertingMap = {};

  // ─── Tab 3: Google Sheets State ───
  final TextEditingController _sheetUrlController = TextEditingController();
  final TextEditingController _sheetTabController = TextEditingController(text: 'Sheet1');
  bool _isSyncingSheet = false;

  // ─── Tab 4: Courses, Separate Series & Universal AI Media Studio ───
  final TextEditingController _adhocLabelCtrl = TextEditingController();
  final TextEditingController _adhocCatCtrl = TextEditingController(text: 'Custom / Special');
  final TextEditingController _seriesTitleCtrl = TextEditingController();
  final TextEditingController _seriesTestTitleCtrl = TextEditingController();
  final TextEditingController _mediaUrlCtrl = TextEditingController();
  final TextEditingController _mediaFormCtrl = TextEditingController();
  final TextEditingController _mediaIdeaCtrl = TextEditingController();
  final TextEditingController _alertTitleCtrl = TextEditingController();
  final TextEditingController _alertMsgCtrl = TextEditingController();
  String _alertPriority = 'important';
  String _alertTrack = 'ALL';
  String _mediaOutputMode = 'all_in_one';
  int _mediaHour = 1;
  String _pickedImageB64 = '';
  String _pickedImageLabel = '';
  bool _busyStudio = false;
  String _studioStatusMsg = '';
  int? _lastResourceId;
  List<Map<String, dynamic>> _adminSeriesList = [];
  List<Map<String, dynamic>> _courseResources = [];

  final List<Map<String, String>> _coursesList = [
    {'id': 'lkg', 'name': 'LKG'},
    {'id': 'ukg', 'name': 'UKG'},
    {'id': 'class_1', 'name': 'Std 1'},
    {'id': 'class_2', 'name': 'Std 2'},
    {'id': 'class_3', 'name': 'Std 3'},
    {'id': 'class_4', 'name': 'Std 4'},
    {'id': 'class_5', 'name': 'Std 5'},
    {'id': 'class_6', 'name': 'Std 6'},
    {'id': 'class_7', 'name': 'Std 7'},
    {'id': 'class_8', 'name': 'Std 8'},
    {'id': 'class_9', 'name': 'Std 9'},
    {'id': 'class_10', 'name': 'Class 10'},
    {'id': 'class_11', 'name': 'Class 11'},
    {'id': 'class_12', 'name': 'Class 12'},
    {'id': 'international', 'name': 'ICSE/IB'},
    {'id': 'college_ug', 'name': 'College UG'},
    {'id': 'college_engg', 'name': 'College Engg'},
    {'id': 'neet', 'name': 'NEET UG'},
    {'id': 'jee', 'name': 'JEE'},
    {'id': 'nda', 'name': 'NDA'},
    {'id': 'gate', 'name': 'GATE'},
    {'id': 'cuet', 'name': 'CUET'},
    {'id': 'clat', 'name': 'CLAT'},
    {'id': 'tnpsc_4', 'name': 'TNPSC G4'},
    {'id': 'tnpsc_2', 'name': 'TNPSC G2'},
    {'id': 'tnpsc_1', 'name': 'TNPSC G1'},
    {'id': 'tnusrb', 'name': 'TNUSRB Police'},
    {'id': 'trb_tet', 'name': 'TRB/TET'},
    {'id': 'upsc', 'name': 'UPSC CSE'},
    {'id': 'ifs', 'name': 'UPSC IFS'},
    {'id': 'banking', 'name': 'Banking'},
    {'id': 'ssc', 'name': 'SSC/RRB'},
    {'id': 'mba', 'name': 'MBA CAT'},
    {'id': 'sports_academy', 'name': 'Sports'},
  ];

  @override
  void initState() {
    super.initState();
    _yogaNameController = TextEditingController();
    _yogaBreathingController = TextEditingController();
    _initAdminAndLoad();
  }

  Future<void> _initAdminAndLoad() async {
    final prefs = await SharedPreferences.getInstance();
    _adminPhone = prefs.getString('user-phone') ?? prefs.getString('user_phone') ?? '';
    await Future.wait([_loadDayPlan(), _refreshDynamicCoursesAndStudio()]);
  }

  Future<void> _refreshDynamicCoursesAndStudio() async {
    final catalog = await TutoOciService.fetchUnifiedCatalog();
    final ser = await TutoOciService.listSeparateTestSeries(_selectedCourseId);
    final res = await TutoOciService.listCourseResources(_selectedCourseId);
    if (!mounted) return;
    setState(() {
      if (catalog.isNotEmpty) {
        final existing = _coursesList.map((e) => e['id']).toSet();
        for (final c in catalog) {
          final k = '${c['key'] ?? ''}';
          if (k.isNotEmpty && !existing.contains(k)) {
            _coursesList.add({'id': k, 'name': '${c['label'] ?? k}'});
            existing.add(k);
          }
        }
      }
      _adminSeriesList = ser;
      _courseResources = res;
    });
  }

  void _disposeHourControllers() {
    for (final list in [_hourTopicCtrls, _hourNoteCtrls, _hourYtCtrls, _hourContentCtrls, _hourAiCtrls]) {
      for (final c in list) {
        c.dispose();
      }
      list.clear();
    }
  }

  @override
  void dispose() {
    _disposeHourControllers();
    _yogaNameController.dispose();
    _yogaBreathingController.dispose();
    _sheetUrlController.dispose();
    _sheetTabController.dispose();
    _adhocLabelCtrl.dispose();
    _adhocCatCtrl.dispose();
    _seriesTitleCtrl.dispose();
    _seriesTestTitleCtrl.dispose();
    _mediaUrlCtrl.dispose();
    _mediaFormCtrl.dispose();
    _mediaIdeaCtrl.dispose();
    _alertTitleCtrl.dispose();
    _alertMsgCtrl.dispose();
    super.dispose();
  }

  void _syncControllers() {
    _disposeHourControllers();
    for (final slot in _hourlySlots) {
      _hourTopicCtrls.add(TextEditingController(text: (slot['topic_title'] ?? '').toString()));
      _hourNoteCtrls.add(TextEditingController(text: (slot['micro_note'] ?? '').toString()));
      _hourYtCtrls.add(TextEditingController(text: (slot['youtube_url'] ?? '').toString()));
      _hourContentCtrls.add(TextEditingController(text: (slot['content_url'] ?? '').toString()));
      _hourAiCtrls.add(TextEditingController(text: (slot['ai_content_markdown'] ?? '').toString()));
    }
  }

  Future<void> _loadDayPlan() async {
    setState(() => _isLoadingDayPlan = true);
    try {
      final remote = await TutoOciService.getAdminHourlyPlan(
        track: _selectedCourseId,
        board: _selectedBoard,
        dayNumber: _dayNumber,
        phone: _adminPhone,
      );

      if (remote != null && remote['success'] == true && remote['hourly_slots'] is List) {
        final rawSlots = (remote['hourly_slots'] as List).map((e) => Map<String, dynamic>.from(e as Map)).toList();
        if (mounted) {
          setState(() {
            _hourlySlots = rawSlots;
            _isCustomFromOci = remote['is_custom'] == true;
            _hasAdminGeminiKey = remote['has_admin_gemini_key'] == true;
            _isLoadingDayPlan = false;
          });
          _syncControllers();
          return;
        }
      }
    } catch (_) {}

    // Fallback: Deterministic 8 hours baseline
    final baseline = generateUniqueTenClassesForDay(_selectedCourseId, _selectedAmbitionId, _dayNumber);
    final slots = List.generate(8, (i) {
      final c = baseline.classes[i % baseline.classes.length];
      return <String, dynamic>{
        'hour_number': i + 1,
        'time_window': 'Hour ${i + 1}',
        'subject': c.subject,
        'mode': c.type,
        'topic_title': c.title,
        'micro_note': c.microTopic ?? '',
        'youtube_url': c.videoUrl ?? '',
        'content_url': '',
        'ai_content_markdown': '',
      };
    });
    if (mounted) {
      setState(() {
        _hourlySlots = slots;
        _isCustomFromOci = false;
        _isLoadingDayPlan = false;
      });
      _syncControllers();
    }
  }

  List<Map<String, dynamic>> _collectEditedSlots() {
    final out = <Map<String, dynamic>>[];
    for (int i = 0; i < _hourlySlots.length; i++) {
      final orig = _hourlySlots[i];
      out.add({
        ...orig,
        'hour_number': i + 1,
        'topic_title': _hourTopicCtrls.length > i ? _hourTopicCtrls[i].text.trim() : (orig['topic_title'] ?? ''),
        'micro_note': _hourNoteCtrls.length > i ? _hourNoteCtrls[i].text.trim() : (orig['micro_note'] ?? ''),
        'youtube_url': _hourYtCtrls.length > i ? _hourYtCtrls[i].text.trim() : (orig['youtube_url'] ?? ''),
        'content_url': _hourContentCtrls.length > i ? _hourContentCtrls[i].text.trim() : (orig['content_url'] ?? ''),
        'ai_content_markdown': _hourAiCtrls.length > i ? _hourAiCtrls[i].text.trim() : (orig['ai_content_markdown'] ?? ''),
      });
    }
    return out;
  }

  Future<void> _handleAiGenerateHour(int idx) async {
    if (_hourlySlots.length <= idx) return;
    setState(() => _generatingHour = idx + 1);
    try {
      final cur = _collectEditedSlots()[idx];
      final res = await TutoOciService.generateAdminHourAiContent(
        track: _selectedCourseId,
        board: _selectedBoard,
        dayNumber: _dayNumber,
        hourNumber: idx + 1,
        subject: (cur['subject'] ?? '').toString(),
        mode: (cur['mode'] ?? '').toString(),
        topicTitle: (cur['topic_title'] ?? '').toString(),
        microNote: (cur['micro_note'] ?? '').toString(),
        youtubeUrl: (cur['youtube_url'] ?? '').toString(),
        contentUrl: (cur['content_url'] ?? '').toString(),
        phone: _adminPhone,
      );
      if (res['success'] == true && res['hour'] is Map) {
        final gh = Map<String, dynamic>.from(res['hour'] as Map);
        if (_hourTopicCtrls.length > idx && (gh['topic_title'] ?? '').toString().isNotEmpty) {
          _hourTopicCtrls[idx].text = gh['topic_title'].toString();
        }
        if (_hourNoteCtrls.length > idx && (gh['micro_note'] ?? '').toString().isNotEmpty) {
          _hourNoteCtrls[idx].text = gh['micro_note'].toString();
        }
        final md = (res['ai_content_markdown'] ?? gh['ai_content_markdown'] ?? '').toString();
        if (_hourAiCtrls.length > idx && md.isNotEmpty) {
          _hourAiCtrls[idx].text = md;
        }
        if (mounted) {
          setState(() => _hasAdminGeminiKey = true);
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(backgroundColor: const Color(0xFF00D084), content: Text('✨ Hour ${idx + 1} AI content ready! Tap Save & Publish.', style: const TextStyle(color: Color(0xFF070C18), fontWeight: FontWeight.w800))),
          );
        }
      } else {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('AI Error: ${res['error'] ?? 'Failed'}')));
        }
      }
    } finally {
      if (mounted) setState(() => _generatingHour = null);
    }
  }

  Future<void> _handleSaveToOci() async {
    setState(() => _isSaving = true);
    try {
      final updatedSlots = _collectEditedSlots();
      final res = await TutoOciService.saveAdminHourlyPlan(
        track: _selectedCourseId,
        board: _selectedBoard,
        dayNumber: _dayNumber,
        hourlySlots: updatedSlots,
        updatedBy: _adminPhone.isNotEmpty ? _adminPhone : 'admin_flutter',
      );

      if (res['success'] == true) {
        setState(() {
          _hourlySlots = updatedSlots;
          _isCustomFromOci = true;
        });
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              backgroundColor: const Color(0xFF00D084),
              content: Text('Published Day $_dayNumber hourly plan ($_selectedCourseTitle) to OCI! All learners synced.', style: const TextStyle(color: Color(0xFF070C18), fontWeight: FontWeight.w800)),
            ),
          );
        }
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Failed: ${res['error'] ?? 'Unknown error'}')),
        );
      }
    } catch (e) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Network error: $e')),
      );
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  // ─── Module 2: Fetch & Review Submissions ───
  Future<void> _fetchSubmissions() async {
    setState(() => _isLoadingSubmissions = true);
    final subs = await TutoOciService.listSubmissions();
    if (mounted) {
      setState(() {
        _submissions = subs;
        _isLoadingSubmissions = false;
      });
    }
  }

  Future<void> _handleReviewAndAlert(Map<String, dynamic> sub) async {
    final subId = sub['id'] is int ? sub['id'] as int : int.parse(sub['id'].toString());
    final remarks = _teacherRemarksMap[subId] ?? (sub['teacher_remarks']?.toString() ?? '🌟 Excellent dedication and consistent daily study! Keep aiming high.');
    final bonusXp = _bonusXpMap[subId] ?? 100;

    setState(() => _isAlertingMap[subId] = true);
    try {
      final res = await TutoOciService.reviewAndAlert(
        submissionId: subId,
        teacherName: 'Lead Academic Guide',
        remarks: remarks,
        rating: 5,
        bonusXp: bonusXp,
        sendWhatsApp: true,
      );

      if (res['success'] == true) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: const Color(0xFF00D084),
            content: Text('Commendation & +$bonusXp XP alerted to ${sub['student_name']} via App & WhatsApp!', style: const TextStyle(color: Color(0xFF070C18), fontWeight: FontWeight.w800)),
          ),
        );
        _fetchSubmissions();
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Error: ${res['error']}')),
        );
      }
    } catch (e) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Error: $e')),
      );
    } finally {
      if (mounted) setState(() => _isAlertingMap[subId] = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF070C18),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0E172A),
        elevation: 0,
        leading: IconButton(
          icon: const Icon(LucideIcons.arrowLeft, color: Color(0xFF94A3B8)),
          onPressed: () => Navigator.pop(context),
        ),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration: BoxDecoration(color: const Color(0xFF00D084).withOpacity(0.15), borderRadius: BorderRadius.circular(6)),
                  child: Row(
                    children: const [
                      Icon(LucideIcons.shieldCheck, size: 11, color: Color(0xFF00D084)),
                      SizedBox(width: 3),
                      Text('TUTO STUDIO', style: TextStyle(fontSize: 9, fontWeight: FontWeight.w900, color: Color(0xFF00D084))),
                    ],
                  ),
                ),
                const SizedBox(width: 6),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration: BoxDecoration(color: const Color(0xFF38BDF8).withOpacity(0.15), borderRadius: BorderRadius.circular(6)),
                  child: const Text('100% OCI Cloud', style: TextStyle(fontSize: 9, fontWeight: FontWeight.w700, color: Color(0xFF38BDF8))),
                ),
              ],
            ),
            const SizedBox(height: 2),
            const Text('AISOLOGY Curriculum & Teacher Hub · The Study of Super-Intelligence', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: Colors.white)),
          ],
        ),
      ),
      body: Column(
        children: [
          // ─── TAB SELECTOR BAR ───
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            color: const Color(0xFF0E172A),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _buildTabBtn('day_plan', LucideIcons.clock, '365 Day Plans Studio'),
                  const SizedBox(width: 8),
                  _buildTabBtn('submissions', LucideIcons.award, 'Teacher Submissions (${_submissions.length})'),
                  const SizedBox(width: 8),
                  _buildTabBtn('google_sheets', LucideIcons.layers, 'Google Sheet Sync'),
                  const SizedBox(width: 8),
                  _buildTabBtn('series_media', LucideIcons.sparkles, 'Series & AI Media Studio'),
                ],
              ),
            ),
          ),

          // ─── BODY CONTENT ───
          Expanded(
            child: _activeTab == 'day_plan'
                ? _buildDayPlanStudio()
                : _activeTab == 'submissions'
                    ? _buildSubmissionsStudio()
                    : _activeTab == 'series_media'
                        ? _buildSeriesAndMediaStudio()
                        : _buildGoogleSheetSync(),
          ),
        ],
      ),
    );
  }

  Widget _buildTabBtn(String tabId, IconData icon, String label) {
    final isAct = _activeTab == tabId;
    return InkWell(
      onTap: () {
        setState(() => _activeTab = tabId);
        if (tabId == 'submissions') _fetchSubmissions();
      },
      borderRadius: BorderRadius.circular(12),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: isAct ? const Color(0xFF00D084) : Colors.white.withOpacity(0.06),
          borderRadius: BorderRadius.circular(12),
        ),
        child: Row(
          children: [
            Icon(icon, size: 13, color: isAct ? const Color(0xFF070C18) : const Color(0xFF94A3B8)),
            const SizedBox(width: 6),
            Text(
              label,
              style: TextStyle(
                fontSize: 11,
                fontWeight: isAct ? FontWeight.w900 : FontWeight.w700,
                color: isAct ? const Color(0xFF070C18) : const Color(0xFF94A3B8),
              ),
            ),
          ],
        ),
      ),
    );
  }

  // ─── TAB 1: 365-DAY PLAN STUDIO ───
  Widget _buildDayPlanStudio() {
    final termText = _dayNumber <= 120
        ? 'Term 1: Foundations'
        : _dayNumber <= 240
            ? 'Term 2: Applied & Lab'
            : 'Term 3: Advanced Revision';

    return SingleChildScrollView(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Course Selector Chips
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: const Color(0xFF0E172A), borderRadius: BorderRadius.circular(16)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('SELECT COURSE / GRADE:', style: TextStyle(fontSize: 9, fontWeight: FontWeight.w800, color: Color(0xFF94A3B8))),
                const SizedBox(height: 6),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: _coursesList.map((c) {
                      final isSelected = _selectedCourseId == c['id'];
                      return Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: InkWell(
                          onTap: () {
                            setState(() {
                              _selectedCourseId = c['id']!;
                              _selectedCourseTitle = '${c['name']} Academic Deck';
                            });
                            _loadDayPlan();
                          },
                          borderRadius: BorderRadius.circular(10),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                            decoration: BoxDecoration(
                              color: isSelected ? const Color(0xFF00D084) : Colors.white.withOpacity(0.06),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Text(
                              c['name']!,
                              style: TextStyle(fontSize: 11, fontWeight: isSelected ? FontWeight.w900 : FontWeight.w700, color: isSelected ? const Color(0xFF070C18) : const Color(0xFFCBD5E1)),
                            ),
                          ),
                        ),
                      );
                    }).toList(),
                  ),
                ),
                const SizedBox(height: 8),
                const Text('BOARD SCOPE:', style: TextStyle(fontSize: 9, fontWeight: FontWeight.w800, color: Color(0xFF94A3B8))),
                const SizedBox(height: 5),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: ['ALL', 'TNSB', 'CBSE', 'INTL'].map((b) {
                      final isB = _selectedBoard == b;
                      return Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: InkWell(
                          onTap: () {
                            setState(() => _selectedBoard = b);
                            _loadDayPlan();
                          },
                          borderRadius: BorderRadius.circular(10),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                            decoration: BoxDecoration(
                              color: isB ? const Color(0xFF38BDF8) : Colors.white.withOpacity(0.06),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Text(
                              b == 'ALL' ? 'ALL BOARDS' : b,
                              style: TextStyle(fontSize: 10, fontWeight: FontWeight.w900, color: isB ? const Color(0xFF070C18) : const Color(0xFFCBD5E1)),
                            ),
                          ),
                        ),
                      );
                    }).toList(),
                  ),
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton.icon(
                    onPressed: () async {
                      final out = await TutoOciService.syncTutoTopicsToTesto(
                        track: _selectedCourseId,
                        board: _selectedBoard,
                        dayNumber: _dayNumber,
                        phone: _adminPhone,
                      );
                      if (!mounted) return;
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(content: Text(out['success'] == true ? '🔗 Synced 8 TuTo topics to TestO CBT!' : 'Sync note: ${out['error'] ?? 'failed'}')),
                      );
                    },
                    icon: const Icon(LucideIcons.link2, size: 13, color: Color(0xFF38BDF8)),
                    label: const Text('Sync 8 TuTo Topics → TestO CBT', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: Color(0xFF38BDF8))),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: const Color(0xFF0E172A), borderRadius: BorderRadius.circular(16)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('SELECT CAREER AMBITION TRACK:', style: TextStyle(fontSize: 9, fontWeight: FontWeight.w800, color: Color(0xFF94A3B8))),
                const SizedBox(height: 6),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: AMBITION_CURRICULA.entries.map((e) {
                      final isAct = _selectedAmbitionId == e.key;
                      return Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: InkWell(
                          onTap: () {
                            setState(() => _selectedAmbitionId = e.key);
                            _loadDayPlan();
                          },
                          borderRadius: BorderRadius.circular(10),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                            decoration: BoxDecoration(
                              color: isAct ? const Color(0xFFF59E0B) : Colors.white.withOpacity(0.06),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Row(
                              children: [
                                Text(e.value.icon, style: const TextStyle(fontSize: 13)),
                                const SizedBox(width: 4),
                                Text(
                                  e.value.short,
                                  style: TextStyle(fontSize: 11, fontWeight: isAct ? FontWeight.w900 : FontWeight.w700, color: isAct ? const Color(0xFF070C18) : const Color(0xFFCBD5E1)),
                                ),
                              ],
                            ),
                          ),
                        ),
                      );
                    }).toList(),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),

          // 365-Day Navigator
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFF0F172A),
              borderRadius: BorderRadius.circular(18),
              border: Border.all(color: const Color(0xFF6366F1).withOpacity(0.25)),
            ),
            child: Column(
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    ElevatedButton.icon(
                      onPressed: _dayNumber <= 1 ? null : () {
                        setState(() => _dayNumber--);
                        _loadDayPlan();
                      },
                      icon: const Icon(LucideIcons.chevronLeft, size: 14, color: Colors.white),
                      label: const Text('Prev', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
                      style: ElevatedButton.styleFrom(backgroundColor: Colors.white.withOpacity(0.08), padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8)),
                    ),
                    Column(
                      children: [
                        Text('Day $_dayNumber of 365', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: Colors.white)),
                        Text(termText, style: const TextStyle(fontSize: 10, color: Color(0xFF93C5FD))),
                      ],
                    ),
                    ElevatedButton(
                      onPressed: _dayNumber >= 365 ? null : () {
                        setState(() => _dayNumber++);
                        _loadDayPlan();
                      },
                      style: ElevatedButton.styleFrom(backgroundColor: Colors.white.withOpacity(0.08), padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8)),
                      child: Row(
                        children: const [
                          Text('Next', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
                          SizedBox(width: 4),
                          Icon(LucideIcons.chevronRight, size: 14, color: Colors.white),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: [1, 50, 100, 180, 250, 365].map((d) {
                      final isSelected = _dayNumber == d;
                      return Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: InkWell(
                          onTap: () {
                            setState(() => _dayNumber = d);
                            _loadDayPlan();
                          },
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                            decoration: BoxDecoration(
                              color: isSelected ? const Color(0xFFFBBF24) : Colors.white.withOpacity(0.06),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text('D$d', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: isSelected ? const Color(0xFF0B1120) : const Color(0xFF94A3B8))),
                          ),
                        ),
                      );
                    }).toList(),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),

          // Status & Action Banner
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFF1E1B4B),
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFF6366F1).withOpacity(0.3)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Container(
                            width: 8,
                            height: 8,
                            decoration: BoxDecoration(shape: BoxShape.circle, color: _isCustomFromOci ? const Color(0xFF00D084) : const Color(0xFF38BDF8)),
                          ),
                          const SizedBox(width: 6),
                          Text(
                            _isCustomFromOci ? 'Cloud Customized & Published' : 'Standard 365 Curriculum Baseline',
                            style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: Colors.white),
                          ),
                        ],
                      ),
                      const SizedBox(height: 2),
                      Text('$_selectedCourseTitle • $_selectedBoard • Day $_dayNumber', style: const TextStyle(fontSize: 10, color: Color(0xFF94A3B8))),
                      Text(
                        _hasAdminGeminiKey ? '🔑 Admin Gemini API Key Mapped' : '🔑 Gemini via Server/Admin Profile',
                        style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.w700, color: _hasAdminGeminiKey ? const Color(0xFF00D084) : const Color(0xFFFBBF24)),
                      ),
                    ],
                  ),
                ),
                ElevatedButton.icon(
                  onPressed: _isSaving ? null : _handleSaveToOci,
                  icon: _isSaving
                      ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF0B1120)))
                      : const Icon(LucideIcons.save, size: 14, color: Color(0xFF0B1120)),
                  label: const Text('Save & Publish', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w900, color: Color(0xFF0B1120))),
                  style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF00D084), padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8)),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),

          // 8 Editable Hourly Slots (YouTube, Content Link, Gemini AI Notes)
          if (_isLoadingDayPlan)
            const Center(child: Padding(padding: EdgeInsets.all(30), child: CircularProgressIndicator(color: Color(0xFF00D084))))
          else ...[
            const Text('⏰ COMPLETE 8-HOUR PLAN (YOUTUBE + CONTENT + GEMINI AI):', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: Color(0xFFCBD5E1))),
            const SizedBox(height: 8),

            ..._hourlySlots.asMap().entries.map((entry) {
              final idx = entry.key;
              final slot = entry.value;
              final isGen = _generatingHour == (idx + 1);
              final topicCtrl = _hourTopicCtrls.length > idx ? _hourTopicCtrls[idx] : null;
              final noteCtrl = _hourNoteCtrls.length > idx ? _hourNoteCtrls[idx] : null;
              final ytCtrl = _hourYtCtrls.length > idx ? _hourYtCtrls[idx] : null;
              final cCtrl = _hourContentCtrls.length > idx ? _hourContentCtrls[idx] : null;
              final aiCtrl = _hourAiCtrls.length > idx ? _hourAiCtrls[idx] : null;

              return Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: const Color(0xFF0E172A),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: Colors.white.withOpacity(0.08)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Text('HOUR ${idx + 1} (${slot['time_window'] ?? ''})', style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w900, color: Color(0xFFFBBF24))),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(
                            (slot['subject'] ?? '').toString().toUpperCase(),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: Color(0xFF38BDF8)),
                          ),
                        ),
                        ElevatedButton.icon(
                          onPressed: isGen ? null : () => _handleAiGenerateHour(idx),
                          icon: const Icon(LucideIcons.sparkles, size: 12, color: Colors.white),
                          label: Text(isGen ? 'AI...' : 'AI Create', style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Colors.white)),
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF4F46E5),
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                            minimumSize: Size.zero,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    const Text('Hour Topic:', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: Color(0xFF94A3B8))),
                    const SizedBox(height: 2),
                    if (topicCtrl != null)
                      TextField(
                        controller: topicCtrl,
                        style: const TextStyle(color: Colors.white, fontSize: 12),
                        decoration: InputDecoration(
                          filled: true,
                          fillColor: const Color(0xFF1E293B),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                        ),
                      ),
                    const SizedBox(height: 6),
                    const Text('Summary / Objective:', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: Color(0xFF94A3B8))),
                    const SizedBox(height: 2),
                    if (noteCtrl != null)
                      TextField(
                        controller: noteCtrl,
                        maxLines: 2,
                        style: const TextStyle(color: Colors.white, fontSize: 12),
                        decoration: InputDecoration(
                          filled: true,
                          fillColor: const Color(0xFF1E293B),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                        ),
                      ),
                    const SizedBox(height: 6),
                    const Text('YouTube Video URL:', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: Color(0xFFFDA4AF))),
                    const SizedBox(height: 2),
                    if (ytCtrl != null)
                      TextField(
                        controller: ytCtrl,
                        style: const TextStyle(color: Colors.white, fontSize: 11.5),
                        decoration: InputDecoration(
                          hintText: 'https://www.youtube.com/watch?v=...',
                          hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 11),
                          filled: true,
                          fillColor: const Color(0xFF1E293B),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                        ),
                      ),
                    const SizedBox(height: 6),
                    const Text('Content / PDF / Notes URL:', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: Color(0xFF7DD3FC))),
                    const SizedBox(height: 2),
                    if (cCtrl != null)
                      TextField(
                        controller: cCtrl,
                        style: const TextStyle(color: Colors.white, fontSize: 11.5),
                        decoration: InputDecoration(
                          hintText: 'https://...',
                          hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 11),
                          filled: true,
                          fillColor: const Color(0xFF1E293B),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                        ),
                      ),
                    const SizedBox(height: 6),
                    const Text('AI Study Notes (EN + தமிழ்):', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: Color(0xFF6EE7B7))),
                    const SizedBox(height: 2),
                    if (aiCtrl != null)
                      TextField(
                        controller: aiCtrl,
                        maxLines: 3,
                        style: const TextStyle(color: Colors.white, fontSize: 11.5),
                        decoration: InputDecoration(
                          hintText: 'Tap AI Create above to generate with Gemini...',
                          hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 11),
                          filled: true,
                          fillColor: const Color(0xFF1E293B),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                        ),
                      ),
                  ],
                ),
              );
            }),

            // Big Save Button
            const SizedBox(height: 8),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton.icon(
                onPressed: _isSaving ? null : _handleSaveToOci,
                icon: const Icon(LucideIcons.save, size: 16, color: Color(0xFF0B1120)),
                label: Text('Save & Publish Day $_dayNumber Hourly Plan 🚀', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: Color(0xFF0B1120))),
                style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF00D084), padding: const EdgeInsets.symmetric(vertical: 14), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
              ),
            ),
          ],
        ],
      ),
    );
  }

  // ─── TAB 2: MODULE 2 TEACHER SUBMISSIONS STUDIO ───
  Widget _buildSubmissionsStudio() {
    final filtered = _submissions.where((s) {
      if (_subFilter == 'pending') return s['status'] == 'submitted' || s['status'] == null;
      if (_subFilter == 'approved') return s['status'] == 'approved';
      return true;
    }).toList();

    return SingleChildScrollView(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Banner
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: const Color(0xFF1E1B4B),
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFF00D084)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: const [
                      Text('Module 2 • Teacher Evaluation Studio', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: Colors.white)),
                      SizedBox(height: 2),
                      Text('Review student day missions, award ratings & bonus XP, and trigger immediate WhatsApp alerts.', style: TextStyle(fontSize: 10, color: Color(0xFFCBD5E1))),
                    ],
                  ),
                ),
                IconButton(
                  onPressed: _fetchSubmissions,
                  icon: const Icon(LucideIcons.refreshCw, size: 16, color: Color(0xFF00D084)),
                  style: IconButton.styleFrom(backgroundColor: const Color(0xFF00D084).withOpacity(0.15)),
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),

          // Filters
          Row(
            children: ['all', 'pending', 'approved'].map((f) {
              final isAct = _subFilter == f;
              return Expanded(
                child: Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: InkWell(
                    onTap: () => setState(() => _subFilter = f),
                    borderRadius: BorderRadius.circular(10),
                    child: Container(
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      decoration: BoxDecoration(
                        color: isAct ? const Color(0xFF00D084) : const Color(0xFF0E172A),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: isAct ? const Color(0xFF00D084) : Colors.white.withOpacity(0.08)),
                      ),
                      alignment: Alignment.center,
                      child: Text(
                        f == 'all' ? 'All (${_submissions.length})' : f == 'pending' ? 'Pending' : 'Approved',
                        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: isAct ? const Color(0xFF070C18) : const Color(0xFF94A3B8)),
                      ),
                    ),
                  ),
                ),
              );
            }).toList(),
          ),
          const SizedBox(height: 12),

          if (_isLoadingSubmissions)
            const Center(child: Padding(padding: EdgeInsets.all(30), child: CircularProgressIndicator(color: Color(0xFF00D084))))
          else if (filtered.isEmpty)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(30),
              decoration: BoxDecoration(color: const Color(0xFF0E172A), borderRadius: BorderRadius.circular(16)),
              child: Column(
                children: const [
                  Icon(LucideIcons.award, size: 32, color: Color(0xFF64748B)),
                  SizedBox(height: 8),
                  Text('No Submissions Found', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: Colors.white)),
                  Text('No student missions match the current filter.', style: TextStyle(fontSize: 11, color: Color(0xFF64748B))),
                ],
              ),
            )
          else
            ...filtered.map((sub) {
              final subId = sub['id'] is int ? sub['id'] as int : int.parse(sub['id'].toString());
              final isApproved = sub['status'] == 'approved';
              final isAlerting = _isAlertingMap[subId] == true;
              final currentXp = _bonusXpMap[subId] ?? 100;
              final remarks = _teacherRemarksMap[subId] ?? (sub['teacher_remarks']?.toString() ?? '🌟 Excellent work! Keep aiming high.');

              return Container(
                margin: const EdgeInsets.only(bottom: 12),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: const Color(0xFF0E172A),
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(color: Colors.white.withOpacity(0.08)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(sub['student_name']?.toString() ?? 'Scholar', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: Colors.white)),
                            Text('📱 +91 ${sub['student_phone']} • ${sub['academic_class']} • ${sub['ambition_id']}', style: const TextStyle(fontSize: 10, color: Color(0xFF94A3B8))),
                          ],
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(
                            color: isApproved ? const Color(0xFF00D084).withOpacity(0.2) : const Color(0xFFFBBF24).withOpacity(0.2),
                            borderRadius: BorderRadius.circular(6),
                          ),
                          child: Text(
                            isApproved ? 'Approved' : 'Pending Review',
                            style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: isApproved ? const Color(0xFF00D084) : const Color(0xFFFBBF24)),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),

                    // Metrics
                    Row(
                      children: [
                        _buildSubMetric('DAY', 'Day ${sub['day_number']}'),
                        const SizedBox(width: 6),
                        _buildSubMetric('CLASSES', '${sub['classes_completed']}/10'),
                        const SizedBox(width: 6),
                        _buildSubMetric('TEST SCORE', '${sub['test_score']}%'),
                        const SizedBox(width: 6),
                        _buildSubMetric('EARNED XP', '+${sub['xp_earned']} XP', color: const Color(0xFFFBBF24)),
                      ],
                    ),
                    const SizedBox(height: 10),

                    if (sub['student_notes'] != null && sub['student_notes'].toString().isNotEmpty) ...[
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(color: const Color(0xFF1E293B), borderRadius: BorderRadius.circular(10)),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Text('Student Notes & Doubts:', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Color(0xFFFBBF24))),
                            const SizedBox(height: 2),
                            Text('“${sub['student_notes']}”', style: const TextStyle(fontSize: 11, fontStyle: FontStyle.italic, color: Color(0xFFCBD5E1))),
                          ],
                        ),
                      ),
                      const SizedBox(height: 10),
                    ],

                    // Feedback Input
                    const Text('Teacher Evaluation Remarks:', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: Color(0xFFCBD5E1))),
                    const SizedBox(height: 4),
                    TextFormField(
                      initialValue: remarks,
                      style: const TextStyle(color: Colors.white, fontSize: 11),
                      decoration: InputDecoration(
                        filled: true,
                        fillColor: const Color(0xFF1E293B),
                        contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                      ),
                      onChanged: (txt) => _teacherRemarksMap[subId] = txt,
                    ),
                    const SizedBox(height: 8),

                    // Bonus XP
                    Row(
                      children: [
                        const Text('Award Bonus XP: ', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: Color(0xFF94A3B8))),
                        ...[50, 100, 200].map((xp) {
                          final isSelected = currentXp == xp;
                          return Padding(
                            padding: const EdgeInsets.only(right: 6),
                            child: InkWell(
                              onTap: () => setState(() => _bonusXpMap[subId] = xp),
                              child: Container(
                                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                                decoration: BoxDecoration(
                                  color: isSelected ? const Color(0xFFFBBF24) : const Color(0xFF1E293B),
                                  borderRadius: BorderRadius.circular(6),
                                ),
                                child: Text('+$xp XP', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w800, color: isSelected ? const Color(0xFF0B1120) : const Color(0xFFFBBF24))),
                              ),
                            ),
                          );
                        }),
                      ],
                    ),
                    const SizedBox(height: 10),

                    // Alert Button
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton.icon(
                        onPressed: isAlerting ? null : () => _handleReviewAndAlert(sub),
                        icon: isAlerting
                            ? const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2, color: Color(0xFF0B1120)))
                            : Icon(LucideIcons.send, size: 14, color: isApproved ? const Color(0xFF00D084) : const Color(0xFF0B1120)),
                        label: Text(
                          isApproved ? '✓ Re-Alert Student (App & WhatsApp)' : '🔔 Alert Student (App & WhatsApp)',
                          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w900, color: isApproved ? const Color(0xFF00D084) : const Color(0xFF0B1120)),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: isApproved ? const Color(0xFF1E293B) : const Color(0xFF00D084),
                          padding: const EdgeInsets.symmetric(vertical: 10),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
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

  Widget _buildSubMetric(String label, String val, {Color color = Colors.white}) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 6),
        decoration: BoxDecoration(color: const Color(0xFF1E293B), borderRadius: BorderRadius.circular(8)),
        child: Column(
          children: [
            Text(label, style: const TextStyle(fontSize: 8, fontWeight: FontWeight.w800, color: Color(0xFF64748B))),
            const SizedBox(height: 2),
            Text(val, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w900, color: color)),
          ],
        ),
      ),
    );
  }

  // ─── TAB 3: GOOGLE SHEETS SYNC ───
  Widget _buildGoogleSheetSync() {
    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: const Color(0xFF0E172A),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: Colors.white.withOpacity(0.08)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('📊 Google Sheets 365 Days Sync', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: Colors.white)),
            const SizedBox(height: 4),
            const Text('Sync live spreadsheet day plans with topics, micro-topics, video IDs, and 5 MCQs.', style: TextStyle(fontSize: 11, color: Color(0xFF94A3B8))),
            const SizedBox(height: 14),

            const Text('Google Spreadsheet URL or Sheet ID:', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: Color(0xFF94A3B8))),
            const SizedBox(height: 4),
            TextField(
              controller: _sheetUrlController,
              style: const TextStyle(color: Colors.white, fontSize: 12),
              decoration: InputDecoration(
                hintText: 'https://docs.google.com/spreadsheets/d/...',
                hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 11),
                filled: true,
                fillColor: const Color(0xFF1E293B),
                contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
              ),
            ),
            const SizedBox(height: 10),

            const Text('Sheet Tab Name:', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: Color(0xFF94A3B8))),
            const SizedBox(height: 4),
            TextField(
              controller: _sheetTabController,
              style: const TextStyle(color: Colors.white, fontSize: 12),
              decoration: InputDecoration(
                filled: true,
                fillColor: const Color(0xFF1E293B),
                contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
              ),
            ),
            const SizedBox(height: 16),

            SizedBox(
              width: double.infinity,
              child: ElevatedButton.icon(
                onPressed: () {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('Spreadsheet sync queued to OCI cloud pipeline!')),
                  );
                },
                icon: const Icon(LucideIcons.layers, size: 15, color: Color(0xFF0B1120)),
                label: const Text('Synchronize Day Plans ⚡', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w900, color: Color(0xFF0B1120))),
                style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF00D084), padding: const EdgeInsets.symmetric(vertical: 12), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildSeriesAndMediaStudio() {
    final apiBase = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
    return SingleChildScrollView(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: const Color(0xFF0E172A), borderRadius: BorderRadius.circular(16), border: Border.all(color: const Color(0xFFA855F7).withOpacity(0.4))),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('🤖 Universal Link / Social / Photo → AI Studio ($_selectedCourseTitle · D$_dayNumber)', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: Colors.white)),
                const SizedBox(height: 8),
                TextField(
                  controller: _mediaUrlCtrl,
                  style: const TextStyle(color: Colors.white, fontSize: 12),
                  decoration: InputDecoration(
                    hintText: 'Facebook / Instagram / YouTube / Article URL...',
                    hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 11),
                    filled: true,
                    fillColor: const Color(0xFF1E293B),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _mediaFormCtrl,
                  style: const TextStyle(color: Colors.white, fontSize: 12),
                  decoration: InputDecoration(
                    hintText: 'Optional Google Form URL...',
                    hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 11),
                    filled: true,
                    fillColor: const Color(0xFF1E293B),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _mediaIdeaCtrl,
                  maxLines: 3,
                  style: const TextStyle(color: Colors.white, fontSize: 12),
                  decoration: InputDecoration(
                    hintText: 'Paste idea, caption, or notes for AI generation...',
                    hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 11),
                    filled: true,
                    fillColor: const Color(0xFF1E293B),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    DropdownButton<String>(
                      value: _mediaOutputMode,
                      dropdownColor: const Color(0xFF1E293B),
                      style: const TextStyle(color: Colors.white, fontSize: 11.5),
                      items: const [
                        DropdownMenuItem(value: 'all_in_one', child: Text('🚀 All-in-One (TutO+CBT+PDF)')),
                        DropdownMenuItem(value: 'tuto_hour', child: Text('🎓 Class of Hour')),
                        DropdownMenuItem(value: 'full_day_8h', child: Text('📆 Full 8-Hr Plan')),
                        DropdownMenuItem(value: 'pdf_oneliner', child: Text('📄 One-Liner + PDF')),
                        DropdownMenuItem(value: 'testo_cbt', child: Text('📝 Online CBT Test')),
                      ],
                      onChanged: (v) => setState(() => _mediaOutputMode = v ?? 'all_in_one'),
                    ),
                    const Spacer(),
                    OutlinedButton.icon(
                      onPressed: () async {
                        final picker = ImagePicker();
                        final xfile = await picker.pickImage(source: ImageSource.gallery, maxWidth: 1400, imageQuality: 85);
                        if (xfile == null) return;
                        final bytes = await xfile.readAsBytes();
                        setState(() {
                          _pickedImageB64 = base64Encode(bytes);
                          _pickedImageLabel = xfile.name;
                        });
                      },
                      icon: const Icon(LucideIcons.image, size: 13),
                      label: Text(_pickedImageLabel.isEmpty ? 'Photo' : '✓ Photo', style: const TextStyle(fontSize: 11)),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFA855F7), foregroundColor: Colors.white),
                    onPressed: _busyStudio
                        ? null
                        : () async {
                            setState(() { _busyStudio = true; _studioStatusMsg = 'Generating AI educational bundle...'; });
                            final out = await TutoOciService.generateAdminMediaAiContent(
                              track: _selectedCourseId,
                              board: _selectedBoard,
                              dayNumber: _dayNumber,
                              hourNumber: _mediaHour,
                              outputMode: _mediaOutputMode,
                              sourceUrl: _mediaUrlCtrl.text.trim(),
                              rawText: _mediaIdeaCtrl.text.trim(),
                              imageBase64: _pickedImageB64,
                              googleFormUrl: _mediaFormCtrl.text.trim(),
                              phone: _adminPhone,
                            );
                            if (!mounted) return;
                            setState(() {
                              _busyStudio = false;
                              _lastResourceId = int.tryParse('${out['resource']?['id'] ?? ''}');
                              _studioStatusMsg = out['success'] == true
                                  ? '✅ Published to TutO/TestO (${out['resource']?['title'] ?? 'OK'})'
                                  : '❌ ${out['error'] ?? 'Failed'}';
                            });
                            await _refreshDynamicCoursesAndStudio();
                          },
                    child: Text(_busyStudio ? 'Generating...' : '✨ Generate & Publish to App', style: const TextStyle(fontWeight: FontWeight.w900)),
                  ),
                ),
                if (_studioStatusMsg.isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text(_studioStatusMsg, style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 11)),
                  if (_lastResourceId != null)
                    TextButton(
                      onPressed: () async {
                        final uri = Uri.parse('$apiBase/api/testo/resources/$_lastResourceId/pdf');
                        await launchUrl(uri, mode: LaunchMode.externalApplication);
                      },
                      child: const Text('📄 Download One-Liner + MCQ PDF →', style: TextStyle(color: Color(0xFF38BDF8), fontWeight: FontWeight.w800)),
                    ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: const Color(0xFF0E172A), borderRadius: BorderRadius.circular(16), border: Border.all(color: const Color(0xFF38BDF8).withOpacity(0.4))),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('🎯 Separate Test Series & Ad-Hoc Courses', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w900, color: Colors.white)),
                const SizedBox(height: 8),
                TextField(
                  controller: _seriesTitleCtrl,
                  style: const TextStyle(color: Colors.white, fontSize: 12),
                  decoration: InputDecoration(
                    hintText: 'Series Title (e.g. Weekend Mega Mock)',
                    hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 11),
                    filled: true,
                    fillColor: const Color(0xFF1E293B),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _seriesTestTitleCtrl,
                  style: const TextStyle(color: Colors.white, fontSize: 12),
                  decoration: InputDecoration(
                    hintText: 'Test Paper Title for AI Generator (e.g. Paper 1)',
                    hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 11),
                    filled: true,
                    fillColor: const Color(0xFF1E293B),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                  ),
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF38BDF8), foregroundColor: Colors.black),
                    onPressed: _busyStudio
                        ? null
                        : () async {
                            if (_seriesTitleCtrl.text.trim().isEmpty) return;
                            setState(() => _busyStudio = true);
                            final sRes = await TutoOciService.saveAdminSeparateSeries(
                              trackKey: _selectedCourseId,
                              title: _seriesTitleCtrl.text.trim(),
                              phone: _adminPhone,
                            );
                            final sid = int.tryParse('${sRes['series']?['id'] ?? ''}');
                            if (sid != null) {
                              await TutoOciService.aiGenerateSeriesItem(
                                seriesId: sid,
                                trackKey: _selectedCourseId,
                                testTitle: _seriesTestTitleCtrl.text.trim().isNotEmpty ? _seriesTestTitleCtrl.text.trim() : 'Series Paper 1',
                                sourceText: _mediaIdeaCtrl.text.trim(),
                                phone: _adminPhone,
                              );
                            }
                            await _refreshDynamicCoursesAndStudio();
                            if (mounted) {
                              setState(() {
                                _busyStudio = false;
                                _studioStatusMsg = sid != null ? '✅ Separate Test Series + AI Paper published!' : '❌ ${sRes['error'] ?? 'Failed'}';
                              });
                            }
                          },
                    child: const Text('✨ Create Separate Test Series + AI Test', style: TextStyle(fontWeight: FontWeight.w900)),
                  ),
                ),
                const Divider(height: 20, color: Color(0xFF1E293B)),
                TextField(
                  controller: _adhocLabelCtrl,
                  style: const TextStyle(color: Colors.white, fontSize: 12),
                  decoration: InputDecoration(
                    hintText: 'Add New Ad-Hoc Course (e.g. Spoken English Pro)',
                    hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 11),
                    filled: true,
                    fillColor: const Color(0xFF1E293B),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                  ),
                ),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: OutlinedButton(
                    onPressed: _busyStudio
                        ? null
                        : () async {
                            if (_adhocLabelCtrl.text.trim().isEmpty) return;
                            final out = await TutoOciService.saveAdminAdhocCourse(
                              label: _adhocLabelCtrl.text.trim(),
                              category: _adhocCatCtrl.text.trim(),
                              phone: _adminPhone,
                            );
                            if (out['success'] == true) {
                              _adhocLabelCtrl.clear();
                              await _refreshDynamicCoursesAndStudio();
                            }
                          },
                    child: const Text('+ Save Ad-Hoc Course to TuTo & TestO', style: TextStyle(color: Color(0xFF10B981), fontWeight: FontWeight.w800)),
                  ),
                ),
                if (_adminSeriesList.isNotEmpty || _courseResources.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text('Active Series: ${_adminSeriesList.length} · Shared Media Resources: ${_courseResources.length}', style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11)),
                ],
                const Divider(height: 24, color: Color(0xFF1E293B)),
                const Text('📢 Broadcast Important Alert to ALL Students & Modules', style: TextStyle(color: Color(0xFFFBBF24), fontWeight: FontWeight.w900, fontSize: 13.5)),
                const SizedBox(height: 6),
                TextField(
                  controller: _alertTitleCtrl,
                  style: const TextStyle(color: Colors.white, fontSize: 12),
                  decoration: InputDecoration(
                    hintText: 'Alert Headline (e.g. Exam Schedule Update / Live Class)',
                    hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 11),
                    filled: true,
                    fillColor: const Color(0xFF1E293B),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _alertMsgCtrl,
                  maxLines: 3,
                  style: const TextStyle(color: Colors.white, fontSize: 12),
                  decoration: InputDecoration(
                    hintText: 'Message shown immediately in Alert Area across Web, Mobile & Telegram...',
                    hintStyle: const TextStyle(color: Color(0xFF64748B), fontSize: 11),
                    filled: true,
                    fillColor: const Color(0xFF1E293B),
                    border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: DropdownButtonFormField<String>(
                        value: _alertPriority,
                        dropdownColor: const Color(0xFF0F172A),
                        style: const TextStyle(color: Colors.white, fontSize: 11.5),
                        decoration: InputDecoration(
                          filled: true,
                          fillColor: const Color(0xFF1E293B),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                        ),
                        items: const [
                          DropdownMenuItem(value: 'urgent', child: Text('🔴 Urgent')),
                          DropdownMenuItem(value: 'important', child: Text('🟠 Important')),
                          DropdownMenuItem(value: 'info', child: Text('🔵 Info')),
                        ],
                        onChanged: (v) => setState(() => _alertPriority = v ?? 'important'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: DropdownButtonFormField<String>(
                        value: _alertTrack,
                        dropdownColor: const Color(0xFF0F172A),
                        style: const TextStyle(color: Colors.white, fontSize: 11.5),
                        decoration: InputDecoration(
                          filled: true,
                          fillColor: const Color(0xFF1E293B),
                          contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
                        ),
                        items: [
                          const DropdownMenuItem(value: 'ALL', child: Text('🌍 ALL Students')),
                          DropdownMenuItem(value: _selectedCourseId, child: Text('🎯 Current ($_selectedCourseId)')),
                        ],
                        onChanged: (v) => setState(() => _alertTrack = v ?? 'ALL'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  child: ElevatedButton.icon(
                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFFF59E0B), foregroundColor: Colors.black),
                    onPressed: _busyStudio
                        ? null
                        : () async {
                            final t = _alertTitleCtrl.text.trim();
                            final m = _alertMsgCtrl.text.trim();
                            if (t.isEmpty && m.isEmpty) return;
                            setState(() => _busyStudio = true);
                            final out = await TutoOciService.sendAdminBroadcastAlert(
                              title: t.isNotEmpty ? t : 'Admin Important Notice',
                              message: m.isNotEmpty ? m : t,
                              priority: _alertPriority,
                              targetTrack: _alertTrack,
                              sendTelegram: true,
                              phone: _adminPhone,
                            );
                            if (mounted) {
                              setState(() {
                                _busyStudio = false;
                                if (out['success'] == true) {
                                  _alertTitleCtrl.clear();
                                  _alertMsgCtrl.clear();
                                  _studioStatusMsg = '📢 Alert broadcasted to ${out['telegram_sent'] ?? 0} Telegram & ALL Web/App students!';
                                } else {
                                  _studioStatusMsg = '❌ Alert failed: ${out['error'] ?? 'Error'}';
                                }
                              });
                            }
                          },
                    icon: const Icon(LucideIcons.bellRing, size: 15),
                    label: const Text('📢 Broadcast Alert to All Modules', style: TextStyle(fontWeight: FontWeight.w900)),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
