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
import '../../auth/providers/auth_provider.dart';

class JobAlertItem {
  final String id;
  final String title;
  final String org;
  final String location;
  final String type;
  final Color badgeColor;
  final String vacancies;
  final String deadline;
  final String qualification;
  final String url;

  const JobAlertItem({
    required this.id,
    required this.title,
    required this.org,
    required this.location,
    required this.type,
    required this.badgeColor,
    required this.vacancies,
    required this.deadline,
    required this.qualification,
    required this.url,
  });

  factory JobAlertItem.fromJson(Map<String, dynamic> j) {
    final rawHex = (j['badge_color'] ?? j['badgeColorHex'] ?? '#10B981').toString().trim();
    Color parsed = const Color(0xFF10B981);
    if (rawHex.startsWith('0x') || rawHex.startsWith('0X')) {
      final v = int.tryParse(rawHex.substring(2), radix: 16);
      if (v != null) parsed = Color(v);
    } else {
      final hex = rawHex.replaceFirst('#', '');
      final v = int.tryParse('FF$hex', radix: 16);
      if (v != null) parsed = Color(v);
    }
    return JobAlertItem(
      id: (j['id'] ?? '').toString(),
      title: (j['title'] ?? '').toString(),
      org: (j['org'] ?? '').toString(),
      location: (j['location'] ?? '').toString(),
      type: (j['category'] ?? j['type'] ?? 'TN Govt').toString(),
      badgeColor: parsed,
      vacancies: (j['vacancies'] ?? '').toString(),
      deadline: (j['deadline'] ?? '').toString(),
      qualification: (j['qualification'] ?? '').toString(),
      url: (j['apply_url'] ?? j['url'] ?? 'https://www.tnpsc.gov.in').toString(),
    );
  }
}

class CareerHubScreen extends ConsumerStatefulWidget {
  const CareerHubScreen({super.key});

  @override
  ConsumerState<CareerHubScreen> createState() => _CareerHubScreenState();
}

class _CareerHubScreenState extends ConsumerState<CareerHubScreen> {
  // 0: All Courses & Features, 1: Best Schools & Colleges, 2: Student Form, 3: SWOT & Videos, 4: Free Govt Aid
  int _tabIndex = 0;
  bool _loading = true;
  bool _saving = false;
  bool _runningSwot = false;
  bool _checkingCutoff = false;
  String _phone10 = '';

  Map<String, dynamic> _swot = {};
  List<Map<String, dynamic>> _categories = [];
  List<Map<String, dynamic>> _institutions = [];
  List<Map<String, dynamic>> _coursesSwot = [];
  List<Map<String, dynamic>> _videos = [];
  List<Map<String, dynamic>> _scholarships = [];
  List<Map<String, dynamic>> _alerts = [];

  String _courseCatFilter = 'all';
  String _courseSearch = '';

  String _selectedCourseId = 'crs_11_12_pcmb';
  String _instCatFilter = 'all';
  String _regionFilter = 'all';
  String _instSearch = '';
  List<String>? _linkedCollegeIds;

  // Cutoff check state
  String _cutoffStream = 'tnea';
  String _cutoffComm = 'BC';
  Map<String, dynamic>? _cutoffOut;
  final _cutoffCtrl = TextEditingController();

  // Student Dossier Form Controllers
  final _nameCtrl = TextEditingController();
  final _classCtrl = TextEditingController();
  final _streamCtrl = TextEditingController();
  final _marksCtrl = TextEditingController();
  final _examCtrl = TextEditingController();
  final _examScoreCtrl = TextEditingController();
  final _districtCtrl = TextEditingController();
  final _dreamCtrl = TextEditingController();
  final _studentVidCtrl = TextEditingController();

  String _stage = 'plus1_plus2';
  String _board = 'TNSB';
  String _englishLevel = 'basic_school';
  String _region = 'tn';
  String _budget = 'govt_aided';
  String _community = 'BC';
  bool _firstGrad = false;

  static const _stageAllowed = ['school', 'iti', 'diploma', 'plus1_plus2', 'ug', 'pg', 'abroad'];
  static const _boardAllowed = ['TNSB', 'CBSE', 'ICSE', 'IB_IGCSE', 'COLLEGE'];
  static const _engAllowed = ['beginner', 'basic_school', 'medium', 'fluent_ielts'];
  static const _regionAllowed = ['tn', 'india', 'abroad'];
  static const _budgetAllowed = ['govt_free', 'govt_aided', 'private_scholarship', 'abroad_loan'];
  static const _commAllowed = ['OC', 'BC', 'BCM', 'MBC', 'SC', 'SCA', 'ST'];

  String _safeChoice(String val, List<String> allowed, String fallback) =>
      allowed.contains(val) ? val : fallback;

  @override
  void initState() {
    super.initState();
    _loadAll();
  }

  @override
  void dispose() {
    _cutoffCtrl.dispose();
    _nameCtrl.dispose();
    _classCtrl.dispose();
    _streamCtrl.dispose();
    _marksCtrl.dispose();
    _examCtrl.dispose();
    _examScoreCtrl.dispose();
    _districtCtrl.dispose();
    _dreamCtrl.dispose();
    _studentVidCtrl.dispose();
    super.dispose();
  }

  String get _apiBase => AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';

  Future<void> _loadAll() async {
    if (mounted) setState(() => _loading = true);
    final prefs = await SharedPreferences.getInstance();
    final user = ref.read(currentUserProvider);
    final raw = (user?.phone ?? prefs.getString('user_phone') ?? '').replaceAll(RegExp(r'\D'), '');
    _phone10 = raw.length >= 10 ? raw.substring(raw.length - 10) : raw;

    try {
      final results = await Future.wait([
        http.get(Uri.parse('$_apiBase/api/edu/admito/hub?phone=$_phone10')).timeout(const Duration(seconds: 9)).catchError((_) => http.Response('{}', 500)),
        http.get(Uri.parse('$_apiBase/api/student/scholarships')).timeout(const Duration(seconds: 7)).catchError((_) => http.Response('{}', 500)),
        http.get(Uri.parse('$_apiBase/api/career/jobs')).timeout(const Duration(seconds: 7)).catchError((_) => http.Response('{}', 500)),
      ]);

      if (results[0].statusCode == 200) {
        final d = json.decode(results[0].body) as Map<String, dynamic>;
        final prof = (d['profile'] is Map) ? Map<String, dynamic>.from(d['profile'] as Map) : <String, dynamic>{};
        _swot = (d['swot'] is Map) ? Map<String, dynamic>.from(d['swot'] as Map) : {};
        _categories = ((d['categories'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
        _institutions = ((d['all_institutions'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
        _coursesSwot = ((d['courses_swot'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
        _videos = ((d['videos'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();

        if (_coursesSwot.isNotEmpty && !_coursesSwot.any((c) => '${c['id']}' == _selectedCourseId)) {
          _selectedCourseId = '${_coursesSwot.first['id']}';
        }

        if (prof.isNotEmpty) {
          _nameCtrl.text = (prof['student_name'] ?? _nameCtrl.text).toString();
          _classCtrl.text = (prof['current_class'] ?? _classCtrl.text).toString();
          _streamCtrl.text = (prof['subject_stream'] ?? _streamCtrl.text).toString();
          _marksCtrl.text = (prof['marks_pct'] ?? _marksCtrl.text).toString();
          _examCtrl.text = (prof['entrance_exam'] ?? _examCtrl.text).toString();
          _examScoreCtrl.text = (prof['entrance_score'] ?? _examScoreCtrl.text).toString();
          _districtCtrl.text = (prof['district'] ?? _districtCtrl.text).toString();
          _dreamCtrl.text = (prof['career_dream'] ?? prof['target_goal'] ?? _dreamCtrl.text).toString();
          _studentVidCtrl.text = (prof['student_intro_video_url'] ?? _studentVidCtrl.text).toString();
          _stage = _safeChoice((prof['stage'] ?? _stage).toString(), _stageAllowed, 'plus1_plus2');
          _board = _safeChoice((prof['board'] ?? _board).toString(), _boardAllowed, 'TNSB');
          _englishLevel = _safeChoice((prof['english_level'] ?? _englishLevel).toString(), _engAllowed, 'basic_school');
          _region = _safeChoice((prof['preferred_region'] ?? _region).toString(), _regionAllowed, 'tn');
          _budget = _safeChoice((prof['budget_band'] ?? _budget).toString(), _budgetAllowed, 'govt_aided');
          _community = _safeChoice((prof['community'] ?? _community).toString(), _commAllowed, 'BC');
          _firstGrad = prof['first_graduate'] == true;
        }
      }
      if (results[1].statusCode == 200) {
        final sMap = json.decode(results[1].body) as Map<String, dynamic>;
        _scholarships = ((sMap['scholarships'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
      }
      if (results[2].statusCode == 200) {
        final jMap = json.decode(results[2].body) as Map<String, dynamic>;
        _alerts = ((jMap['jobs'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
      }
    } catch (_) {}

    if (mounted) setState(() => _loading = false);
  }

  Future<void> _saveDossier() async {
    if (_phone10.length < 10) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Login first to save your admission details.')));
      return;
    }
    setState(() => _saving = true);
    try {
      final res = await http.post(
        Uri.parse('$_apiBase/api/edu/admito/profile'),
        headers: {'Content-Type': 'application/json'},
        body: json.encode({
          'phone': _phone10,
          'student_name': _nameCtrl.text.trim(),
          'stage': _stage,
          'current_class': _classCtrl.text.trim(),
          'board': _board,
          'subject_stream': _streamCtrl.text.trim(),
          'marks_pct': _marksCtrl.text.trim(),
          'entrance_exam': _examCtrl.text.trim(),
          'entrance_score': _examScoreCtrl.text.trim(),
          'english_level': _englishLevel,
          'preferred_region': _region,
          'budget_band': _budget,
          'district': _districtCtrl.text.trim(),
          'community': _community,
          'career_dream': _dreamCtrl.text.trim(),
          'target_goal': _dreamCtrl.text.trim(),
          'student_intro_video_url': _studentVidCtrl.text.trim(),
          'first_graduate': _firstGrad,
        }),
      );
      final data = json.decode(res.body) as Map<String, dynamic>;
      if (res.statusCode == 200 && data['swot'] is Map) {
        _swot = Map<String, dynamic>.from(data['swot'] as Map);
        if (mounted) {
          setState(() => _tabIndex = 3);
          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('✅ Saved! Showing your SWOT Report & Counseling Videos.')));
        }
        await _loadAll();
      } else {
        throw Exception(data['error'] ?? 'Could not save details');
      }
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Save error: $e')));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _runSwot({bool useAi = false, String collegeId = '', String? overrideCourseId}) async {
    final targetCourseId = overrideCourseId ?? _selectedCourseId;
    setState(() {
      _selectedCourseId = targetCourseId;
      _runningSwot = true;
    });
    try {
      final res = await http.post(
        Uri.parse('$_apiBase/api/edu/admito/swot'),
        headers: {'Content-Type': 'application/json'},
        body: json.encode({
          'phone': _phone10,
          'target_course_id': targetCourseId,
          'target_college_id': collegeId,
          'use_ai': useAi,
        }),
      );
      final data = json.decode(res.body) as Map<String, dynamic>;
      if (res.statusCode == 200 && data['swot'] is Map && mounted) {
        setState(() {
          _swot = Map<String, dynamic>.from(data['swot'] as Map);
          _tabIndex = 3;
        });
      }
    } catch (_) {}
    if (mounted) setState(() => _runningSwot = false);
  }

  Future<void> _checkCutoff() async {
    final s = num.tryParse(_cutoffCtrl.text.trim());
    if (s == null) return;
    setState(() => _checkingCutoff = true);
    try {
      final res = await http.post(
        Uri.parse('$_apiBase/api/edu/admito/cutoff'),
        headers: {'Content-Type': 'application/json'},
        body: json.encode({'stream': _cutoffStream, 'score': s, 'community': _cutoffComm}),
      );
      final data = json.decode(res.body) as Map<String, dynamic>;
      if (mounted) setState(() => _cutoffOut = (data['evaluation'] as Map?)?.cast<String, dynamic>());
    } catch (_) {}
    if (mounted) setState(() => _checkingCutoff = false);
  }

  Future<void> _openExternalUrl(String url) async {
    final uri = Uri.tryParse(url);
    if (uri != null && await canLaunchUrl(uri)) {
      await launchUrl(uri, mode: LaunchMode.externalApplication);
    }
  }

  void _openCourseColleges(Map<String, dynamic> course) {
    final rawIds = (course['related_college_ids'] as List?)?.map((e) => e.toString()).toList();
    setState(() {
      _selectedCourseId = '${course['id']}';
      _linkedCollegeIds = (rawIds != null && rawIds.isNotEmpty) ? rawIds : null;
      _instCatFilter = (course['category'] ?? 'all').toString();
      _regionFilter = 'all';
      _instSearch = '';
      _tabIndex = 1;
    });
  }

  @override
  Widget build(BuildContext context) {
    final isTa = ref.watch(appLangProvider) == 'ta';
    return Scaffold(
      backgroundColor: const Color(0xFF0A0F1E),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0D1526),
        elevation: 0,
        leading: IconButton(
          icon: const Icon(LucideIcons.arrowLeft, color: Colors.white),
          onPressed: () => context.canPop() ? context.pop() : context.go('/home'),
        ),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              isTa ? 'AdmitO சேர்க்கை வழிகாட்டி' : 'AdmitO Admission Guide',
              style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w900),
            ),
            Text(
              isTa
                  ? '${_coursesSwot.length} படிப்புகள் · ${_institutions.length} பள்ளி/கல்லூரிகள் · SWOT'
                  : '${_coursesSwot.length} Courses · ${_institutions.length} Schools/Colleges · CA, Law, Film, Fashion, ITI, PG',
              style: const TextStyle(color: Color(0xFFFBBF24), fontSize: 10.5, fontWeight: FontWeight.w700),
              overflow: TextOverflow.ellipsis,
            ),
          ],
        ),
        actions: [
          IconButton(
            onPressed: _loadAll,
            icon: const Icon(LucideIcons.refreshCw, color: Colors.white70, size: 18),
          ),
        ],
      ),
      body: Column(
        children: [
          Container(
            color: const Color(0xFF0D1526),
            padding: const EdgeInsets.fromLTRB(12, 6, 12, 10),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _tabChip(0, LucideIcons.bookOpen, isTa ? '1. படிப்புகள் & தகுதி' : '1. All Courses (${_coursesSwot.length})'),
                  const SizedBox(width: 8),
                  _tabChip(1, LucideIcons.school, isTa ? '2. பள்ளி & கல்லூரிகள்' : '2. Schools & Colleges (${_institutions.length})'),
                  const SizedBox(width: 8),
                  _tabChip(2, LucideIcons.clipboardList, isTa ? '3. என் விவரம்' : '3. Student Form'),
                  const SizedBox(width: 8),
                  _tabChip(3, LucideIcons.scale, isTa ? '4. SWOT & வீடியோ' : '4. SWOT & Videos'),
                  const SizedBox(width: 8),
                  _tabChip(4, LucideIcons.award, isTa ? '5. உதவித்தொகை' : '5. Free Govt Aid'),
                ],
              ),
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator(color: Color(0xFF10B981)))
                : RefreshIndicator(
                    onRefresh: _loadAll,
                    child: ListView(
                      padding: const EdgeInsets.all(14),
                      children: [
                        Container(
                          margin: const EdgeInsets.only(bottom: 12),
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: const Color(0xFF0F172A),
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: const Color(0xFFFBBF24).withValues(alpha: 0.38)),
                          ),
                          child: Row(
                            children: [
                              ClipRRect(
                                borderRadius: BorderRadius.circular(8),
                                child: Image.asset('assets/vis_admito_pathways.jpg', width: 96, height: 54, fit: BoxFit.cover),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      isTa ? '🧭 கல்வி & வேலைவாய்ப்பு வழிகாட்டி' : '🧭 Visual Pathways: School → Career',
                                      style: const TextStyle(color: Color(0xFFFCD34D), fontSize: 11.5, fontWeight: FontWeight.w900),
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      isTa
                                          ? 'CBSE/IB, ITI, டிப்ளமோ, CA, Law, திரைப்படம், பேஷன் & வெளிநாடு.'
                                          : 'Schools, ITI, Diploma, CA, Law, Film, Fashion, Medical, PG & Abroad.',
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
                        if (_tabIndex == 0) _buildCoursesTab(isTa),
                        if (_tabIndex == 1) _buildInstitutionsTab(isTa),
                        if (_tabIndex == 2) _buildFormTab(isTa),
                        if (_tabIndex == 3) _buildSwotVideosTab(isTa),
                        if (_tabIndex == 4) _buildGovtAidTab(isTa),
                      ],
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _tabChip(int idx, IconData icon, String label) {
    final active = _tabIndex == idx;
    return InkWell(
      onTap: () => setState(() => _tabIndex = idx),
      borderRadius: BorderRadius.circular(999),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 8),
        decoration: BoxDecoration(
          color: active ? const Color(0xFF10B981) : const Color(0xFF131D33),
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: active ? const Color(0xFF34D399) : Colors.white12),
        ),
        child: Row(
          children: [
            Icon(icon, size: 14, color: active ? Colors.black : const Color(0xFF94A3B8)),
            const SizedBox(width: 6),
            Text(label, style: TextStyle(color: active ? Colors.black : Colors.white, fontSize: 11.5, fontWeight: FontWeight.w800)),
          ],
        ),
      ),
    );
  }

  InputDecoration _deco(String label) => InputDecoration(
        labelText: label,
        labelStyle: const TextStyle(color: Color(0xFF94A3B8), fontSize: 12),
        filled: true,
        fillColor: const Color(0xFF0A0F1E),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFF1E293B))),
      );

  Widget _linksWrap(List rawLinks, {String fallbackUrl = ''}) {
    final links = rawLinks.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
    if (links.isEmpty && fallbackUrl.isNotEmpty) {
      links.add({'label': 'Official Portal', 'url': fallbackUrl});
    }
    if (links.isEmpty) return const SizedBox.shrink();
    return Wrap(
      spacing: 6,
      runSpacing: 6,
      children: links.map((lnk) {
        final lbl = (lnk['label'] ?? 'Portal').toString();
        final url = (lnk['url'] ?? '').toString();
        return InkWell(
          onTap: () => _openExternalUrl(url),
          borderRadius: BorderRadius.circular(999),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
            decoration: BoxDecoration(
              color: const Color(0xFF0F2942),
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: const Color(0xFF38BDF8).withValues(alpha: 0.45)),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(lbl, style: const TextStyle(color: Color(0xFF7DD3FC), fontSize: 11, fontWeight: FontWeight.w700)),
                const SizedBox(width: 4),
                const Icon(LucideIcons.externalLink, size: 11, color: Color(0xFF7DD3FC)),
              ],
            ),
          ),
        );
      }).toList(),
    );
  }

  // ── TAB 0: ALL COURSES, QUALIFICATIONS, FEATURES & RELATED COLLEGES ─────────
  Widget _buildCoursesTab(bool isTa) {
    final filtered = _coursesSwot.where((c) {
      if (_courseCatFilter != 'all' && '${c['category']}' != _courseCatFilter) return false;
      if (_courseSearch.isNotEmpty) {
        final q = _courseSearch.toLowerCase();
        final feats = ((c['features'] as List?) ?? []).join(' ');
        final hay = '${c['title']} ${c['tamil_title']} ${c['qualification']} ${c['exams']} ${c['career_outcomes']} $feats'.toLowerCase();
        if (!hay.contains(q)) return false;
      }
      return true;
    }).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          onChanged: (v) => setState(() => _courseSearch = v.trim()),
          style: const TextStyle(color: Colors.white, fontSize: 13),
          decoration: _deco('Search Courses (CA, Law, Film, Fashion, ITI, Diploma, MBBS, AI, MBA...)'),
        ),
        const SizedBox(height: 8),
        if (_categories.isNotEmpty)
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: _categories.map((ct) {
                final id = '${ct['id']}';
                final lbl = isTa && '${ct['tamil_label'] ?? ''}'.isNotEmpty ? '${ct['tamil_label']}' : '${ct['label']}';
                final sel = _courseCatFilter == id;
                return Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(lbl, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: sel ? Colors.black : Colors.white)),
                    selected: sel,
                    selectedColor: const Color(0xFF10B981),
                    backgroundColor: const Color(0xFF0F172A),
                    onSelected: (_) => setState(() => _courseCatFilter = id),
                  ),
                );
              }).toList(),
            ),
          ),
        const SizedBox(height: 10),
        if (filtered.isEmpty)
          const Padding(
            padding: EdgeInsets.all(20),
            child: Text('No courses matched. Switch category back to All.', style: TextStyle(color: Color(0xFF94A3B8))),
          ),
        ...filtered.map((c) {
          final feats = ((c['features'] as List?) ?? []).map((e) => e.toString()).toList();
          final relCols = ((c['related_colleges'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
          final links = (c['links'] as List?) ?? [];
          return Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: const Color(0xFF0F172A),
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.3)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: [
                    _pill('${c['category'] ?? c['stage']}'.toUpperCase().replaceAll('_', ' '), const Color(0xFF10B981)),
                    _pill('⏳ ${c['fees_or_duration'] ?? ''}', const Color(0xFF38BDF8)),
                    _pill('${c['region'] ?? 'INDIA & TN'}'.toUpperCase(), const Color(0xFFFBBF24)),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  isTa && '${c['tamil_title'] ?? ''}'.isNotEmpty ? '${c['tamil_title']}' : '${c['title']}',
                  style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w900),
                ),
                if (isTa && '${c['title'] ?? ''}'.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text('${c['title']}', style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11)),
                ],
                const SizedBox(height: 8),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: const Color(0x1410B981),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: const Color(0x3310B981)),
                  ),
                  child: Text(
                    '🎓 Qualification Needed: ${c['qualification'] ?? '10th / 12th / UG Merit'}',
                    style: const TextStyle(color: Color(0xFFA7F3D0), fontSize: 12, fontWeight: FontWeight.w700),
                  ),
                ),
                const SizedBox(height: 6),
                Text('🎯 Exams / Entry: ${c['exams'] ?? ''}', style: const TextStyle(color: Color(0xFF7DD3FC), fontSize: 12)),
                if ('${c['career_outcomes'] ?? ''}'.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text('💼 Careers: ${c['career_outcomes']}', style: const TextStyle(color: Color(0xFFFDE68A), fontSize: 12)),
                ],
                if (feats.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  const Text('✨ Key Features:', style: TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 4),
                  ...feats.map((ft) => Padding(
                        padding: const EdgeInsets.only(bottom: 3),
                        child: Text('• $ft', style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 11.5, height: 1.35)),
                      )),
                ],
                if (relCols.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  const Text('🏫 Top Related Colleges / Schools:', style: TextStyle(color: Color(0xFF6EE7B7), fontSize: 11.5, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 5),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: relCols.map((rc) {
                      return InkWell(
                        onTap: () => _openExternalUrl('${rc['portal_url']}'),
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
                          decoration: BoxDecoration(
                            color: const Color(0x1A10B981),
                            borderRadius: BorderRadius.circular(999),
                            border: Border.all(color: const Color(0x5510B981)),
                          ),
                          child: Text('🏫 ${rc['name']} ↗', style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 10.5, fontWeight: FontWeight.w700)),
                        ),
                      );
                    }).toList(),
                  ),
                ],
                const SizedBox(height: 8),
                _linksWrap(links),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: ElevatedButton(
                        onPressed: () => _openCourseColleges(c),
                        style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black, padding: const EdgeInsets.symmetric(vertical: 8)),
                        child: Text('🏫 Colleges (${relCols.length}) →', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 11.5)),
                      ),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton(
                      onPressed: () => _runSwot(useAi: false, overrideCourseId: '${c['id']}'),
                      style: OutlinedButton.styleFrom(foregroundColor: const Color(0xFFFBBF24), side: const BorderSide(color: Color(0xFFFBBF24)), padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8)),
                      child: const Text('⚖️ Check SWOT', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 11.5)),
                    ),
                  ],
                ),
              ],
            ),
          );
        }),
      ],
    );
  }

  Widget _pill(String text, Color c) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
        decoration: BoxDecoration(color: c.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(6)),
        child: Text(text, style: TextStyle(color: c, fontSize: 9.5, fontWeight: FontWeight.w900)),
      );

  // ── TAB 1: BEST SCHOOLS, ITI, DIPLOMA, COLLEGES & PG DIRECTORY ──────────────
  Widget _buildInstitutionsTab(bool isTa) {
    final filtered = _institutions.where((c) {
      if (_linkedCollegeIds != null && _linkedCollegeIds!.isNotEmpty && _linkedCollegeIds!.contains('${c['id']}')) {
        // explicit course match stays visible
      } else {
        if (_instCatFilter != 'all' && '${c['category']}' != _instCatFilter) return false;
      }
      if (_regionFilter != 'all' && '${c['region']}' != _regionFilter) return false;
      if (_instSearch.isNotEmpty) {
        final q = _instSearch.toLowerCase();
        final co = ((c['courses_offered'] as List?) ?? []).join(' ');
        final ft = ((c['features'] as List?) ?? []).join(' ');
        final hay = '${c['name']} ${c['tamil_name']} ${c['city']} ${c['board']} ${c['qualification_required']} $co $ft'.toLowerCase();
        if (!hay.contains(q)) return false;
      }
      return true;
    }).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(13),
          decoration: BoxDecoration(color: const Color(0xFF0F172A), borderRadius: BorderRadius.circular(16), border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.35))),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('🎯 Check Eligibility (TNEA / NEET / CLAT / CAT / TANCET / GATE / NIFT / Diploma)', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 12.5)),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      initialValue: _cutoffStream,
                      dropdownColor: const Color(0xFF0F172A),
                      style: const TextStyle(color: Colors.white, fontSize: 11.5),
                      decoration: _deco('Exam'),
                      items: const [
                        DropdownMenuItem(value: 'tnea', child: Text('TNEA (/200)')),
                        DropdownMenuItem(value: 'neet', child: Text('NEET (/720)')),
                        DropdownMenuItem(value: 'clat', child: Text('CLAT Law (/120)')),
                        DropdownMenuItem(value: 'cat', child: Text('IIM CAT (%ile)')),
                        DropdownMenuItem(value: 'tancet', child: Text('TANCET PG (%ile)')),
                        DropdownMenuItem(value: 'gate', child: Text('GATE PG (/100)')),
                        DropdownMenuItem(value: 'nift', child: Text('NIFT/NID (/100)')),
                        DropdownMenuItem(value: 'diploma', child: Text('10th Dip/ITI (/500)')),
                        DropdownMenuItem(value: 'tnpsc', child: Text('TNPSC')),
                      ],
                      onChanged: (v) => setState(() => _cutoffStream = v ?? 'tnea'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(width: 84, child: TextField(controller: _cutoffCtrl, keyboardType: TextInputType.number, style: const TextStyle(color: Colors.white, fontSize: 12.5), decoration: _deco('Score'))),
                  const SizedBox(width: 8),
                  SizedBox(
                    width: 74,
                    child: DropdownButtonFormField<String>(
                      initialValue: _cutoffComm,
                      dropdownColor: const Color(0xFF0F172A),
                      style: const TextStyle(color: Colors.white, fontSize: 11.5),
                      decoration: _deco('Quota'),
                      items: _commAllowed.map((c) => DropdownMenuItem(value: c, child: Text(c))).toList(),
                      onChanged: (v) => setState(() => _cutoffComm = v ?? 'BC'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              ElevatedButton(
                onPressed: _checkingCutoff ? null : _checkCutoff,
                style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black),
                child: Text(_checkingCutoff ? 'Checking...' : 'Check Eligibility Band →', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 12)),
              ),
              if (_cutoffOut != null) ...[
                const SizedBox(height: 8),
                Text('${_cutoffOut!['band_recommendation'] ?? ''}', style: const TextStyle(color: Color(0xFFA7F3D0), fontSize: 12)),
                if ('${_cutoffOut!['portal'] ?? ''}'.isNotEmpty)
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton(onPressed: () => _openExternalUrl('${_cutoffOut!['portal']}'), child: const Text('Official Portal ↗')),
                  ),
              ],
            ],
          ),
        ),
        if (_linkedCollegeIds != null && _linkedCollegeIds!.isNotEmpty) ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(color: const Color(0x1A10B981), borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0x5510B981))),
            child: Row(
              children: [
                const Expanded(child: Text('🔗 Showing colleges for selected course.', style: TextStyle(color: Color(0xFFA7F3D0), fontSize: 12))),
                TextButton(
                  onPressed: () => setState(() {
                    _linkedCollegeIds = null;
                    _instCatFilter = 'all';
                  }),
                  child: const Text('Show All'),
                ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 12),
        TextField(
          onChanged: (v) => setState(() => _instSearch = v.trim()),
          style: const TextStyle(color: Colors.white, fontSize: 13),
          decoration: _deco('Search NIFT, ICAI CA, Law, FTII, ITI, Polytechnic, IIM, JNV, CBSE, Germany...'),
        ),
        const SizedBox(height: 8),
        if (_categories.isNotEmpty)
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: _categories.map((ct) {
                final id = '${ct['id']}';
                final sel = _instCatFilter == id;
                final lbl = isTa && '${ct['tamil_label'] ?? ''}'.isNotEmpty ? '${ct['tamil_label']}' : '${ct['label']}';
                return Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(lbl, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: sel ? Colors.black : Colors.white)),
                    selected: sel,
                    selectedColor: const Color(0xFF38BDF8),
                    backgroundColor: const Color(0xFF0F172A),
                    onSelected: (_) => setState(() {
                      _linkedCollegeIds = null;
                      _instCatFilter = id;
                    }),
                  ),
                );
              }).toList(),
            ),
          ),
        const SizedBox(height: 8),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              ('all', 'All Locations'),
              ('tn', 'Tamil Nadu'),
              ('india', 'All India'),
              ('abroad', 'Abroad'),
            ].map((pair) {
              final sel = _regionFilter == pair.$1;
              return Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ChoiceChip(
                  label: Text(pair.$2, style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: sel ? Colors.black : Colors.white)),
                  selected: sel,
                  selectedColor: const Color(0xFFFBBF24),
                  backgroundColor: const Color(0xFF0F172A),
                  onSelected: (_) => setState(() => _regionFilter = pair.$1),
                ),
              );
            }).toList(),
          ),
        ),
        const SizedBox(height: 10),
        ...filtered.map((col) {
          final sw = (col['swot'] as Map?) ?? {};
          final good = ((sw['s'] as List?) ?? []).isNotEmpty ? sw['s'][0] : '';
          final warn = ((sw['t'] as List?) ?? []).isNotEmpty ? sw['t'][0] : (((sw['w'] as List?) ?? []).isNotEmpty ? sw['w'][0] : '');
          final coursesOff = ((col['courses_offered'] as List?) ?? []).map((e) => e.toString()).toList();
          final feats = ((col['features'] as List?) ?? []).map((e) => e.toString()).toList();
          final links = (col['links'] as List?) ?? [];

          return Container(
            margin: const EdgeInsets.only(bottom: 11),
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: const Color(0xFF0F172A), borderRadius: BorderRadius.circular(16), border: Border.all(color: const Color(0xFF1E293B))),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: [
                    _pill('${col['institution_type'] ?? col['board']}', const Color(0xFF38BDF8)),
                    _pill('${col['board']}', const Color(0xFF10B981)),
                    _pill('${col['region']}'.toUpperCase(), const Color(0xFFFBBF24)),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  isTa && (col['tamil_name'] ?? '').toString().isNotEmpty ? '${col['tamil_name']}' : '${col['name']}',
                  style: const TextStyle(color: Colors.white, fontSize: 14.5, fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 3),
                Text('📍 ${col['city']} · 💰 ${col['fees_band']}', style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5)),
                if ('${col['qualification_required'] ?? ''}'.isNotEmpty) ...[
                  const SizedBox(height: 3),
                  Text('🎓 Eligibility: ${col['qualification_required']}', style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 11.5, fontWeight: FontWeight.w700)),
                ],
                const SizedBox(height: 2),
                Text('🎯 ${col['cutoff_or_eligibility']}', style: const TextStyle(color: Color(0xFF7DD3FC), fontSize: 11.5)),
                if (coursesOff.isNotEmpty) ...[
                  const SizedBox(height: 7),
                  Wrap(
                    spacing: 5,
                    runSpacing: 5,
                    children: coursesOff.map((cName) => Container(
                          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                          decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.06), borderRadius: BorderRadius.circular(999)),
                          child: Text(cName, style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 10.5)),
                        )).toList(),
                  ),
                ],
                if (feats.isNotEmpty) ...[
                  const SizedBox(height: 7),
                  ...feats.map((ft) => Padding(
                        padding: const EdgeInsets.only(bottom: 2),
                        child: Text('✨ $ft', style: const TextStyle(color: Color(0xFFCBD5E1), fontSize: 11.5)),
                      )),
                ],
                const Divider(color: Color(0xFF1E293B), height: 14),
                Text('💪 Good: $good', style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 11.5)),
                const SizedBox(height: 2),
                Text('⚠️ Watch: $warn', style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 11.5)),
                const SizedBox(height: 8),
                _linksWrap(links, fallbackUrl: '${col['portal_url'] ?? ''}'),
                const SizedBox(height: 8),
                Row(
                  children: [
                    ElevatedButton(
                      onPressed: () => _runSwot(useAi: false, collegeId: '${col['id']}'),
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF1E293B), foregroundColor: const Color(0xFFFBBF24), padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6)),
                      child: const Text('⚖️ College SWOT', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton.icon(
                      onPressed: () => _openExternalUrl('${col['portal_url']}'),
                      style: OutlinedButton.styleFrom(foregroundColor: const Color(0xFF34D399), side: const BorderSide(color: Color(0xFF10B981)), padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6)),
                      icon: const Icon(LucideIcons.externalLink, size: 12),
                      label: const Text('Official Portal', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                    ),
                  ],
                ),
              ],
            ),
          );
        }),
      ],
    );
  }

  // ── TAB 2: STUDENT DOSSIER FORM ─────────────────────────────────────────────
  Widget _buildFormTab(bool isTa) {
    return Container(
      padding: const EdgeInsets.all(15),
      decoration: BoxDecoration(
        color: const Color(0xFF0F172A),
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: const Color(0xFF10B981).withValues(alpha: 0.35)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            isTa ? '📝 உங்கள் படிப்பு & சேர்க்கை விவரங்கள்' : '📝 Your Complete Student Info (Saved to DB)',
            style: const TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w900),
          ),
          const SizedBox(height: 4),
          Text(
            isTa ? 'பள்ளி, ITI/டிப்ளமோ, கல்லூரி, SWOT & ஆலோசனை வீடியோ பெற எளிய விவரங்களைப் பதியவும்.' : 'Simple form for School (CBSE/IB), ITI, Diploma, CA, Law, Film, Fashion, UG, PG or Abroad.',
            style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5),
          ),
          const SizedBox(height: 12),
          TextField(controller: _nameCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _deco('Student Full Name')),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            initialValue: _safeChoice(_stage, _stageAllowed, 'plus1_plus2'),
            dropdownColor: const Color(0xFF0F172A),
            style: const TextStyle(color: Colors.white, fontSize: 12.5),
            decoration: _deco('Looking Admission For'),
            items: const [
              DropdownMenuItem(value: 'school', child: Text('School (LKG–10: CBSE / IB / Samacheer / Sainik)')),
              DropdownMenuItem(value: 'iti', child: Text('ITI & Industrial Skill Trades (8th / 10th)')),
              DropdownMenuItem(value: 'diploma', child: Text('Polytechnic & Paramedical Diploma (10th/12th)')),
              DropdownMenuItem(value: 'plus1_plus2', child: Text('11th / 12th (+1 / +2) & Stream Plan')),
              DropdownMenuItem(value: 'ug', child: Text('UG / Spec (CA, Law, Film, Fashion, Med, Engg)')),
              DropdownMenuItem(value: 'pg', child: Text('Best PG (MBA / MCA / M.Tech / M.Sc / LLM / MD)')),
              DropdownMenuItem(value: 'abroad', child: Text('Spoken English / IELTS & Abroad Study')),
            ],
            onChanged: (v) => setState(() => _stage = v ?? 'plus1_plus2'),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(child: TextField(controller: _classCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _deco('Current Class / Degree'))),
              const SizedBox(width: 8),
              Expanded(child: TextField(controller: _marksCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _deco('Marks % / Score'))),
            ],
          ),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            initialValue: _safeChoice(_board, _boardAllowed, 'TNSB'),
            dropdownColor: const Color(0xFF0F172A),
            style: const TextStyle(color: Colors.white, fontSize: 12.5),
            decoration: _deco('School Board / University'),
            items: const [
              DropdownMenuItem(value: 'TNSB', child: Text('Tamil Nadu Samacheer (TNSB)')),
              DropdownMenuItem(value: 'CBSE', child: Text('CBSE / NCERT')),
              DropdownMenuItem(value: 'ICSE', child: Text('ICSE / ISC')),
              DropdownMenuItem(value: 'IB_IGCSE', child: Text('IB / Cambridge International')),
              DropdownMenuItem(value: 'COLLEGE', child: Text('University / Polytechnic / ITI')),
            ],
            onChanged: (v) => setState(() => _board = v ?? 'TNSB'),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(child: TextField(controller: _streamCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _deco('Subjects / Group'))),
              const SizedBox(width: 8),
              Expanded(child: TextField(controller: _examCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _deco('Exam (NEET/JEE/CLAT/CA)'))),
            ],
          ),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            initialValue: _safeChoice(_englishLevel, _engAllowed, 'basic_school'),
            dropdownColor: const Color(0xFF0F172A),
            style: const TextStyle(color: Colors.white, fontSize: 12.5),
            decoration: _deco('English Comfort'),
            items: const [
              DropdownMenuItem(value: 'beginner', child: Text('Need Basic Spoken English Help')),
              DropdownMenuItem(value: 'basic_school', child: Text('School Level (Can Read)')),
              DropdownMenuItem(value: 'medium', child: Text('Good (Interview Ready)')),
              DropdownMenuItem(value: 'fluent_ielts', child: Text('Strong / Abroad IELTS Ready')),
            ],
            onChanged: (v) => setState(() => _englishLevel = v ?? 'basic_school'),
          ),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            initialValue: _safeChoice(_region, _regionAllowed, 'tn'),
            dropdownColor: const Color(0xFF0F172A),
            style: const TextStyle(color: Colors.white, fontSize: 12.5),
            decoration: _deco('Where You Want to Study'),
            items: const [
              DropdownMenuItem(value: 'tn', child: Text('Within Tamil Nadu')),
              DropdownMenuItem(value: 'india', child: Text('Top All-India (IIT / NLU / NIFT / FTII / AIIMS)')),
              DropdownMenuItem(value: 'abroad', child: Text('Abroad (Germany Free / UK / Singapore)')),
            ],
            onChanged: (v) => setState(() => _region = v ?? 'tn'),
          ),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            initialValue: _safeChoice(_budget, _budgetAllowed, 'govt_aided'),
            dropdownColor: const Color(0xFF0F172A),
            style: const TextStyle(color: Colors.white, fontSize: 12.5),
            decoration: _deco('Fee & Budget Plan'),
            items: const [
              DropdownMenuItem(value: 'govt_free', child: Text('Free / Govt Merit Seat Only')),
              DropdownMenuItem(value: 'govt_aided', child: Text('Govt Aided / Low Fee + Scholarship')),
              DropdownMenuItem(value: 'private_scholarship', child: Text('Private College / Loan')),
              DropdownMenuItem(value: 'abroad_loan', child: Text('Abroad Scholarship / Loan')),
            ],
            onChanged: (v) => setState(() => _budget = v ?? 'govt_aided'),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(child: TextField(controller: _districtCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _deco('District'))),
              const SizedBox(width: 8),
              SizedBox(
                width: 110,
                child: DropdownButtonFormField<String>(
                  initialValue: _safeChoice(_community, _commAllowed, 'BC'),
                  dropdownColor: const Color(0xFF0F172A),
                  style: const TextStyle(color: Colors.white, fontSize: 12.5),
                  decoration: _deco('Quota'),
                  items: _commAllowed.map((c) => DropdownMenuItem(value: c, child: Text(c))).toList(),
                  onChanged: (v) => setState(() => _community = v ?? 'BC'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          TextField(controller: _dreamCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _deco('Dream Course / Job Goal (CA, Law, Film, Fashion, ITI...)')),
          const SizedBox(height: 10),
          TextField(controller: _studentVidCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _deco('Student YouTube Intro Link (Optional)')),
          CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            value: _firstGrad,
            activeColor: const Color(0xFF10B981),
            title: const Text('First Graduate in Family (Govt Tuition Fee Waiver)', style: TextStyle(color: Colors.white, fontSize: 12.5)),
            onChanged: (v) => setState(() => _firstGrad = v ?? false),
          ),
          ElevatedButton.icon(
            onPressed: _saving ? null : _saveDossier,
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF10B981),
              foregroundColor: Colors.black,
              padding: const EdgeInsets.symmetric(vertical: 13),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            ),
            icon: const Icon(LucideIcons.check, size: 16),
            label: Text(_saving ? 'Saving...' : 'Save Info & Get My SWOT Report →', style: const TextStyle(fontWeight: FontWeight.w900)),
          ),
        ],
      ),
    );
  }

  // ── TAB 3: SWOT & RECORDED VIDEO GUIDE ──────────────────────────────────────
  Widget _buildSwotVideosTab(bool isTa) {
    final sList = ((_swot['strengths'] as List?) ?? []).map((e) => e.toString()).toList();
    final wList = ((_swot['weaknesses'] as List?) ?? []).map((e) => e.toString()).toList();
    final oList = ((_swot['opportunities'] as List?) ?? []).map((e) => e.toString()).toList();
    final tList = ((_swot['threats'] as List?) ?? []).map((e) => e.toString()).toList();
    final tamilSum = (_swot['tamil_summary'] ?? '').toString();
    final aiNote = (_swot['ai_counselor_note'] ?? '').toString();
    final courseIds = _coursesSwot.map((c) => '${c['id']}').toList();
    final safeCourseId = courseIds.contains(_selectedCourseId)
        ? _selectedCourseId
        : (courseIds.isNotEmpty ? courseIds.first : '');
    final activeCourse = _coursesSwot.cast<Map<String, dynamic>?>().firstWhere(
          (c) => '${c?['id']}' == safeCourseId,
          orElse: () => null,
        );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: const Color(0xFF0F172A), borderRadius: BorderRadius.circular(16), border: Border.all(color: const Color(0xFF38BDF8).withValues(alpha: 0.4))),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text('⚖️ Course + Student SWOT Check', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 14)),
              const SizedBox(height: 8),
              if (courseIds.isNotEmpty)
                DropdownButtonFormField<String>(
                  initialValue: safeCourseId,
                  isExpanded: true,
                  dropdownColor: const Color(0xFF0F172A),
                  style: const TextStyle(color: Colors.white, fontSize: 12),
                  decoration: _deco('Pick Course or Specialization'),
                  items: _coursesSwot
                      .map((c) => DropdownMenuItem(value: '${c['id']}', child: Text('${c['title']}', overflow: TextOverflow.ellipsis)))
                      .toList(),
                  onChanged: (v) => setState(() => _selectedCourseId = v ?? _selectedCourseId),
                ),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: ElevatedButton(
                      onPressed: _runningSwot ? null : () => _runSwot(useAi: false),
                      style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black),
                      child: const Text('Check SWOT', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 12)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: OutlinedButton(
                      onPressed: _runningSwot ? null : () => _runSwot(useAi: true),
                      style: OutlinedButton.styleFrom(foregroundColor: const Color(0xFF38BDF8), side: const BorderSide(color: Color(0xFF38BDF8))),
                      child: Text(_runningSwot ? '...' : '✨ AI Deep Advice', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12)),
                    ),
                  ),
                ],
              ),
              if (activeCourse != null) ...[
                const SizedBox(height: 8),
                Text('🎓 Qualification: ${activeCourse['qualification'] ?? ''}', style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 11.5)),
                const SizedBox(height: 6),
                _linksWrap((activeCourse['links'] as List?) ?? []),
              ],
            ],
          ),
        ),
        if (tamilSum.isNotEmpty) ...[
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: const Color(0x1A10B981), borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0x5510B981))),
            child: Text('🇮🇳 $tamilSum', style: const TextStyle(color: Color(0xFFA7F3D0), fontSize: 12, fontWeight: FontWeight.w600)),
          ),
        ],
        const SizedBox(height: 10),
        _swotBox('💪 Strengths (உங்கள் பலம்)', sList, const Color(0xFF10B981)),
        const SizedBox(height: 8),
        _swotBox('🌱 Weaknesses to Fix (சரி செய்ய வேண்டியவை)', wList, const Color(0xFFF59E0B)),
        const SizedBox(height: 8),
        _swotBox('🚀 Opportunities (சிறந்த வாய்ப்புகள்)', oList, const Color(0xFF38BDF8)),
        const SizedBox(height: 8),
        _swotBox('⚠️ Risks & Warnings (கவனிக்க வேண்டியவை)', tList, const Color(0xFFF43F5E)),
        if (aiNote.isNotEmpty) ...[
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.all(13),
            decoration: BoxDecoration(color: const Color(0x1AA78BFA), borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0x55A78BFA))),
            child: Text('🤖 $aiNote', style: const TextStyle(color: Colors.white, fontSize: 12, height: 1.45)),
          ),
        ],
        const SizedBox(height: 14),
        const Text('🎥 Recorded Student Counseling Videos (YouTube)', style: TextStyle(color: Colors.white, fontSize: 14.5, fontWeight: FontWeight.w900)),
        const SizedBox(height: 8),
        ..._videos.map((v) => Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: const Color(0xFF0F172A),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: v['is_personal'] == true ? const Color(0xFFFBBF24) : const Color(0xFF1E293B)),
              ),
              child: ListTile(
                contentPadding: EdgeInsets.zero,
                leading: Icon(LucideIcons.circlePlay, color: v['is_personal'] == true ? const Color(0xFFFBBF24) : const Color(0xFF38BDF8)),
                title: Text(
                  '${v['is_personal'] == true ? '⭐ YOUR VIDEO: ' : ''}${isTa && (v['tamil_title'] ?? '').toString().isNotEmpty ? v['tamil_title'] : v['title']}',
                  style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w800),
                ),
                subtitle: Text((v['summary'] ?? '').toString(), style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5)),
                trailing: const Icon(LucideIcons.externalLink, color: Color(0xFF34D399), size: 16),
                onTap: () => _openExternalUrl('${v['youtube_url']}'),
              ),
            )),
      ],
    );
  }

  Widget _swotBox(String title, List<String> items, Color color) {
    return Container(
      padding: const EdgeInsets.all(13),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: color.withValues(alpha: 0.4)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: TextStyle(color: color, fontWeight: FontWeight.w900, fontSize: 13)),
          const SizedBox(height: 6),
          ...(items.isEmpty ? ['Submit your Student Form first for personalized points.'] : items).map((line) => Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Text('• $line', style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 12, height: 1.35)),
              )),
        ],
      ),
    );
  }

  // ── TAB 4: FREE GOVT SCHOLARSHIPS & DATES ───────────────────────────────────
  Widget _buildGovtAidTab(bool isTa) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text('🏅 Free Govt Scholarships & Fee Waivers', style: TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w900)),
        const SizedBox(height: 8),
        ..._scholarships.map((s) => Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(13),
              decoration: BoxDecoration(color: const Color(0xFF0F172A), borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFF1E293B))),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(isTa && (s['name_ta'] ?? '').toString().isNotEmpty ? '${s['name_ta']}' : '${s['name_en']}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 13)),
                        const SizedBox(height: 2),
                        Text('${s['eligibility'] ?? ''}', style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5)),
                      ],
                    ),
                  ),
                  TextButton(onPressed: () => _openExternalUrl('${s['portal'] ?? ''}'), child: const Text('Apply ↗')),
                ],
              ),
            )),
        const SizedBox(height: 14),
        const Text('🔔 Live Exam & Counseling Dates', style: TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w900)),
        const SizedBox(height: 8),
        ..._alerts.take(8).map((a) => Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: const Color(0xFF0F172A), borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFF1E293B))),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('${a['title'] ?? ''}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 12.5)),
                  Text('${a['org'] ?? ''} · Deadline: ${a['deadline'] ?? 'Open'}', style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11)),
                ],
              ),
            )),
      ],
    );
  }
}
