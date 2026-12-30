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
  int _tabIndex = 0; // 0: My Info Form, 1: SWOT & Videos, 2: Schools & Colleges, 3: Free Govt Aid
  bool _loading = true;
  bool _saving = false;
  bool _runningSwot = false;
  bool _checkingCutoff = false;
  String _phone10 = '';

  Map<String, dynamic> _swot = {};
  List<Map<String, dynamic>> _institutions = [];
  List<Map<String, dynamic>> _coursesSwot = [];
  List<Map<String, dynamic>> _videos = [];
  List<Map<String, dynamic>> _scholarships = [];
  List<Map<String, dynamic>> _alerts = [];

  String _selectedCourseId = 'crs_11_12_pcmb';
  String _stageFilter = 'all';
  String _regionFilter = 'all';
  String _instSearch = '';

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
        _institutions = ((d['all_institutions'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
        _coursesSwot = ((d['courses_swot'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
        _videos = ((d['videos'] as List?) ?? []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();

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
          _stage = (prof['stage'] ?? _stage).toString();
          _board = (prof['board'] ?? _board).toString();
          _englishLevel = (prof['english_level'] ?? _englishLevel).toString();
          _region = (prof['preferred_region'] ?? _region).toString();
          _budget = (prof['budget_band'] ?? _budget).toString();
          _community = (prof['community'] ?? _community).toString();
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
          setState(() => _tabIndex = 1);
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

  Future<void> _runSwot({bool useAi = false, String collegeId = ''}) async {
    setState(() => _runningSwot = true);
    try {
      final res = await http.post(
        Uri.parse('$_apiBase/api/edu/admito/swot'),
        headers: {'Content-Type': 'application/json'},
        body: json.encode({
          'phone': _phone10,
          'target_course_id': _selectedCourseId,
          'target_college_id': collegeId,
          'use_ai': useAi,
        }),
      );
      final data = json.decode(res.body) as Map<String, dynamic>;
      if (res.statusCode == 200 && data['swot'] is Map && mounted) {
        setState(() {
          _swot = Map<String, dynamic>.from(data['swot'] as Map);
          _tabIndex = 1;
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
              isTa ? 'பள்ளி (CBSE/IB), கல்லூரி (UG/PG) & SWOT' : 'Schools, UG/PG Colleges, SWOT & Abroad',
              style: const TextStyle(color: Color(0xFFFBBF24), fontSize: 10.5, fontWeight: FontWeight.w700),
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
                  _tabChip(0, LucideIcons.clipboardList, isTa ? '1. என் விவரம்' : '1. Student Form'),
                  const SizedBox(width: 8),
                  _tabChip(1, LucideIcons.scale, isTa ? '2. SWOT & வீடியோ' : '2. SWOT & Videos'),
                  const SizedBox(width: 8),
                  _tabChip(2, LucideIcons.school, isTa ? '3. பள்ளி / கல்லூரி' : '3. Schools & Colleges'),
                  const SizedBox(width: 8),
                  _tabChip(3, LucideIcons.award, isTa ? '4. உதவித்தொகை' : '4. Free Govt Aid'),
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
                        if (_tabIndex == 0) _buildFormTab(isTa),
                        if (_tabIndex == 1) _buildSwotVideosTab(isTa),
                        if (_tabIndex == 2) _buildInstitutionsTab(isTa),
                        if (_tabIndex == 3) _buildGovtAidTab(isTa),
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
            isTa ? 'பள்ளி, கல்லூரி, SWOT & ஆலோசனை வீடியோ பெற எளிய விவரங்களைப் பதியவும்.' : 'Simple form for School (CBSE/IB), +1/+2, UG, PG or Study Abroad.',
            style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5),
          ),
          const SizedBox(height: 12),
          TextField(controller: _nameCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _deco('Student Full Name')),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            initialValue: _stage,
            dropdownColor: const Color(0xFF0F172A),
            style: const TextStyle(color: Colors.white, fontSize: 12.5),
            decoration: _deco('Looking Admission For'),
            items: const [
              DropdownMenuItem(value: 'school', child: Text('School (LKG–10: CBSE / IB / Samacheer)')),
              DropdownMenuItem(value: 'plus1_plus2', child: Text('11th / 12th (+1 / +2) & After 12th')),
              DropdownMenuItem(value: 'ug', child: Text('UG College (NEET Med / Engg / Arts / Law)')),
              DropdownMenuItem(value: 'pg', child: Text('PG After Degree (MBA / MCA / M.Tech / M.Sc)')),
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
            initialValue: _board,
            dropdownColor: const Color(0xFF0F172A),
            style: const TextStyle(color: Colors.white, fontSize: 12.5),
            decoration: _deco('School Board / University'),
            items: const [
              DropdownMenuItem(value: 'TNSB', child: Text('Tamil Nadu Samacheer (TNSB)')),
              DropdownMenuItem(value: 'CBSE', child: Text('CBSE / NCERT')),
              DropdownMenuItem(value: 'ICSE', child: Text('ICSE / ISC')),
              DropdownMenuItem(value: 'IB_IGCSE', child: Text('IB / Cambridge International')),
              DropdownMenuItem(value: 'COLLEGE', child: Text('College University')),
            ],
            onChanged: (v) => setState(() => _board = v ?? 'TNSB'),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(child: TextField(controller: _streamCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _deco('Subjects / Group'))),
              const SizedBox(width: 8),
              Expanded(child: TextField(controller: _examCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _deco('Exam (NEET/JEE/TNEA)'))),
            ],
          ),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            initialValue: _englishLevel,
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
            initialValue: _region,
            dropdownColor: const Color(0xFF0F172A),
            style: const TextStyle(color: Colors.white, fontSize: 12.5),
            decoration: _deco('Where You Want to Study'),
            items: const [
              DropdownMenuItem(value: 'tn', child: Text('Within Tamil Nadu')),
              DropdownMenuItem(value: 'india', child: Text('Top All-India (IIT / NIT / AIIMS / DU)')),
              DropdownMenuItem(value: 'abroad', child: Text('Abroad (Germany Free / UK / Singapore)')),
            ],
            onChanged: (v) => setState(() => _region = v ?? 'tn'),
          ),
          const SizedBox(height: 10),
          DropdownButtonFormField<String>(
            initialValue: _budget,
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
                  initialValue: _community,
                  dropdownColor: const Color(0xFF0F172A),
                  style: const TextStyle(color: Colors.white, fontSize: 12.5),
                  decoration: _deco('Quota'),
                  items: ['OC', 'BC', 'BCM', 'MBC', 'SC', 'SCA', 'ST'].map((c) => DropdownMenuItem(value: c, child: Text(c))).toList(),
                  onChanged: (v) => setState(() => _community = v ?? 'BC'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          TextField(controller: _dreamCtrl, style: const TextStyle(color: Colors.white, fontSize: 13), decoration: _deco('Dream Course / Job Goal')),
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

  Widget _buildSwotVideosTab(bool isTa) {
    final sList = ((_swot['strengths'] as List?) ?? []).map((e) => e.toString()).toList();
    final wList = ((_swot['weaknesses'] as List?) ?? []).map((e) => e.toString()).toList();
    final oList = ((_swot['opportunities'] as List?) ?? []).map((e) => e.toString()).toList();
    final tList = ((_swot['threats'] as List?) ?? []).map((e) => e.toString()).toList();
    final tamilSum = (_swot['tamil_summary'] ?? '').toString();
    final aiNote = (_swot['ai_counselor_note'] ?? '').toString();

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
              DropdownButtonFormField<String>(
                initialValue: _selectedCourseId,
                dropdownColor: const Color(0xFF0F172A),
                style: const TextStyle(color: Colors.white, fontSize: 12),
                decoration: _deco('Pick Course to Check Fit'),
                items: _coursesSwot.map((c) => DropdownMenuItem(value: '${c['id']}', child: Text('${c['title']}', overflow: TextOverflow.ellipsis))).toList(),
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

  Widget _buildInstitutionsTab(bool isTa) {
    final filtered = _institutions.where((c) {
      if (_stageFilter != 'all' && c['stage'] != _stageFilter) return false;
      if (_regionFilter != 'all' && c['region'] != _regionFilter) return false;
      if (_instSearch.isNotEmpty && !'${c['name']} ${c['tamil_name']} ${c['city']} ${c['board']}'.toLowerCase().contains(_instSearch.toLowerCase())) {
        return false;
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
              const Text('🎯 Check Your Seat Eligibility (Cutoff Check)', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w900, fontSize: 13.5)),
              const SizedBox(height: 8),
              Row(
                children: [
                  Expanded(
                    child: DropdownButtonFormField<String>(
                      initialValue: _cutoffStream,
                      dropdownColor: const Color(0xFF0F172A),
                      style: const TextStyle(color: Colors.white, fontSize: 12),
                      decoration: _deco('Exam'),
                      items: const [
                        DropdownMenuItem(value: 'tnea', child: Text('TNEA (/200)')),
                        DropdownMenuItem(value: 'neet', child: Text('NEET (/720)')),
                        DropdownMenuItem(value: 'tnpsc', child: Text('TNPSC')),
                      ],
                      onChanged: (v) => setState(() => _cutoffStream = v ?? 'tnea'),
                    ),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(width: 90, child: TextField(controller: _cutoffCtrl, keyboardType: TextInputType.number, style: const TextStyle(color: Colors.white, fontSize: 12.5), decoration: _deco('Score'))),
                  const SizedBox(width: 8),
                  SizedBox(
                    width: 78,
                    child: DropdownButtonFormField<String>(
                      initialValue: _cutoffComm,
                      dropdownColor: const Color(0xFF0F172A),
                      style: const TextStyle(color: Colors.white, fontSize: 12),
                      decoration: _deco('Quota'),
                      items: ['OC', 'BC', 'BCM', 'MBC', 'SC', 'SCA', 'ST'].map((c) => DropdownMenuItem(value: c, child: Text(c))).toList(),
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
              ],
            ],
          ),
        ),
        const SizedBox(height: 12),
        TextField(
          onChanged: (v) => setState(() => _instSearch = v.trim()),
          style: const TextStyle(color: Colors.white, fontSize: 13),
          decoration: _deco('Search Schools (CBSE, IB, JNV), IIT, AIIMS, PG, Abroad...'),
        ),
        const SizedBox(height: 8),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            children: [
              ('all', 'All Levels'),
              ('school', 'Schools (CBSE/IB)'),
              ('ug', 'UG Colleges'),
              ('pg', 'PG Degrees'),
              ('english', 'English Bridge'),
              ('abroad', 'Abroad Study'),
            ].map((pair) {
              final sel = _stageFilter == pair.$1;
              return Padding(
                padding: const EdgeInsets.only(right: 6),
                child: ChoiceChip(
                  label: Text(pair.$2, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: sel ? Colors.black : Colors.white)),
                  selected: sel,
                  selectedColor: const Color(0xFF38BDF8),
                  backgroundColor: const Color(0xFF0F172A),
                  onSelected: (_) => setState(() => _stageFilter = pair.$1),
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
          return Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: const Color(0xFF0F172A), borderRadius: BorderRadius.circular(16), border: Border.all(color: const Color(0xFF1E293B))),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${col['board']} · ${col['region'].toString().toUpperCase()}', style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 10.5, fontWeight: FontWeight.w800)),
                const SizedBox(height: 3),
                Text(
                  isTa && (col['tamil_name'] ?? '').toString().isNotEmpty ? '${col['tamil_name']}' : '${col['name']}',
                  style: const TextStyle(color: Colors.white, fontSize: 14, fontWeight: FontWeight.w900),
                ),
                const SizedBox(height: 3),
                Text('📍 ${col['city']} · 💰 ${col['fees_band']}', style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5)),
                Text('🎯 ${col['cutoff_or_eligibility']}', style: const TextStyle(color: Color(0xFF7DD3FC), fontSize: 11.5)),
                const Divider(color: Color(0xFF1E293B), height: 14),
                Text('💪 Good: $good', style: const TextStyle(color: Color(0xFF6EE7B7), fontSize: 11.5)),
                const SizedBox(height: 2),
                Text('⚠️ Watch: $warn', style: const TextStyle(color: Color(0xFFFCA5A5), fontSize: 11.5)),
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
