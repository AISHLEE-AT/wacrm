import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/env.dart';

class EduVaultAnalyticsScreen extends StatefulWidget {
  final int initialTabIndex;
  const EduVaultAnalyticsScreen({super.key, this.initialTabIndex = 0});

  @override
  State<EduVaultAnalyticsScreen> createState() => _EduVaultAnalyticsScreenState();
}

class _EduVaultAnalyticsScreenState extends State<EduVaultAnalyticsScreen> {
  late int _tabIndex;
  bool _loading = true;
  String _phone = '';
  String _bookmarkFilter = 'all';
  String _parentReportText = '';
  bool _loadingParentRep = false;
  Map<String, dynamic> _data = {};
  Map<String, dynamic> _psycho = {};
  List<Map<String, dynamic>> _dueRevision = [];

  final _subjCtrl = TextEditingController(text: 'Physics');
  final _titleCtrl = TextEditingController();
  final _noteCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _tabIndex = widget.initialTabIndex.clamp(0, 2);
    _loadDashboard();
  }

  @override
  void dispose() {
    _subjCtrl.dispose();
    _titleCtrl.dispose();
    _noteCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadDashboard() async {
    setState(() => _loading = true);
    try {
      final prefs = await SharedPreferences.getInstance();
      final p = (prefs.getString('user_phone') ?? prefs.getString('user-phone') ?? '').trim();
      _phone = p;
      if (p.length >= 10) {
        final base = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
        final [dashRes, psychRes, revRes] = await Future.wait([
          http.get(Uri.parse('$base/api/edu/dashboard?phone=${Uri.encodeComponent(p)}')).timeout(const Duration(seconds: 10)),
          http.get(Uri.parse('$base/api/edu/analytics/psychometric?phone=${Uri.encodeComponent(p)}')).timeout(const Duration(seconds: 8)),
          http.get(Uri.parse('$base/api/edu/revision/due?phone=${Uri.encodeComponent(p)}')).timeout(const Duration(seconds: 8)),
        ]);
        if (mounted) {
          setState(() {
            if (dashRes.statusCode == 200) _data = json.decode(dashRes.body) as Map<String, dynamic>;
            if (psychRes.statusCode == 200) _psycho = json.decode(psychRes.body) as Map<String, dynamic>;
            if (revRes.statusCode == 200) {
              final revBody = json.decode(revRes.body) as Map<String, dynamic>;
              _dueRevision = ((revBody['items'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
            }
          });
        }
      }
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _updateGoalMinutes(int mins) async {
    if (_phone.length < 10) return;
    try {
      final base = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
      final res = await http
          .post(
            Uri.parse('$base/api/edu/goal'),
            headers: {'Content-Type': 'application/json'},
            body: json.encode({'phone': _phone, 'daily_target_minutes': mins}),
          )
          .timeout(const Duration(seconds: 8));
      if (res.statusCode == 200) {
        final parsed = json.decode(res.body) as Map<String, dynamic>;
        if (mounted) setState(() => _data = parsed);
      }
    } catch (_) {}
  }

  Future<void> _loadParentReport({bool sendTelegram = false}) async {
    if (_phone.length < 10) return;
    setState(() => _loadingParentRep = true);
    try {
      final base = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
      if (sendTelegram) {
        final res = await http
            .post(
              Uri.parse('$base/api/edu/parent-report/send-telegram'),
              headers: {'Content-Type': 'application/json'},
              body: json.encode({'phone': _phone, 'force': true}),
            )
            .timeout(const Duration(seconds: 8));
        final d = json.decode(res.body) as Map<String, dynamic>;
        final msg = d['sent'] == true ? '✅ Sent Weekly Parent Report on ₹0 Telegram!' : (d['error'] ?? 'Could not send Telegram').toString();
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
          if (d['report'] is Map) {
            setState(() => _parentReportText = (d['report']['whatsapp_share_text'] ?? '').toString());
          }
        }
      } else {
        final res = await http
            .get(Uri.parse('$base/api/edu/parent-report?phone=${Uri.encodeComponent(_phone)}'))
            .timeout(const Duration(seconds: 8));
        if (res.statusCode == 200 && mounted) {
          final d = json.decode(res.body) as Map<String, dynamic>;
          setState(() => _parentReportText = (d['report']?['whatsapp_share_text'] ?? '').toString());
        }
      }
    } catch (_) {}
    if (mounted) setState(() => _loadingParentRep = false);
  }

  Future<void> _addFormulaBookmark() async {
    final title = _titleCtrl.text.trim();
    final note = _noteCtrl.text.trim();
    final subj = _subjCtrl.text.trim().isEmpty ? 'General' : _subjCtrl.text.trim();
    if (title.isEmpty || note.isEmpty || _phone.length < 10) return;
    try {
      final base = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
      final refId = 'formula_${DateTime.now().millisecondsSinceEpoch}';
      final res = await http
          .post(
            Uri.parse('$base/api/edu/bookmarks'),
            headers: {'Content-Type': 'application/json'},
            body: json.encode({
              'phone': _phone,
              'item_type': 'formula',
              'item_ref_id': refId,
              'subject': subj,
              'title': title,
              'content_json': {'text': note},
            }),
          )
          .timeout(const Duration(seconds: 8));
      if (res.statusCode == 200 || res.statusCode == 201) {
        _titleCtrl.clear();
        _noteCtrl.clear();
        await _loadDashboard();
      }
    } catch (_) {}
  }

  Future<void> _reviewRevisionCard(String id, String quality) async {
    if (_phone.length < 10 || id.isEmpty) return;
    try {
      final base = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
      await http.post(
        Uri.parse('$base/api/edu/revision/review'),
        headers: {'Content-Type': 'application/json'},
        body: json.encode({'phone': _phone, 'revision_id': id, 'quality': quality}),
      ).timeout(const Duration(seconds: 8));
      await _loadDashboard();
    } catch (_) {}
  }

  Future<void> _deleteBookmark(String id) async {
    if (_phone.length < 10 || id.isEmpty) return;
    try {
      final base = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
      await http
          .delete(Uri.parse('$base/api/edu/bookmarks/${Uri.encodeComponent(id)}?phone=${Uri.encodeComponent(_phone)}'))
          .timeout(const Duration(seconds: 8));
      await _loadDashboard();
    } catch (_) {}
  }

  Future<void> _toggleScholarship(String code, String? currentStatus) async {
    if (_phone.length < 10 || code.isEmpty) return;
    final next = currentStatus == 'applied' ? 'remove' : 'applied';
    try {
      final base = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
      await http
          .post(
            Uri.parse('$base/api/edu/scholarships/toggle'),
            headers: {'Content-Type': 'application/json'},
            body: json.encode({'phone': _phone, 'scholarship_code': code, 'status': next}),
          )
          .timeout(const Duration(seconds: 8));
      await _loadDashboard();
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final student = (_data['student'] as Map?)?.cast<String, dynamic>() ?? {};
    final activity7d = ((_data['activity_7d'] as List?) ?? []).cast<Map>();
    final mastery = ((_data['subject_mastery'] as List?) ?? []).cast<Map>();
    final tests = ((_data['recent_tests'] as List?) ?? []).cast<Map>();
    final bookmarks = ((_data['bookmarks'] as List?) ?? []).cast<Map>();
    final doubts = ((_data['doubts'] as List?) ?? []).cast<Map>();
    final scholarships = ((_data['scholarships'] as List?) ?? []).cast<Map>();

    return Scaffold(
      backgroundColor: const Color(0xFF060A14),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0D1526),
        leading: IconButton(
          icon: const Icon(LucideIcons.arrowLeft, color: Colors.white),
          onPressed: () => context.canPop() ? context.pop() : context.go('/'),
        ),
        title: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('AISOLOGY · Vault & Analytics', style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800)),
            Text('The Study of Super-Intelligence', style: TextStyle(color: Color(0xFF10B981), fontSize: 10.5)),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(LucideIcons.refreshCw, color: Colors.white70, size: 19),
            onPressed: _loadDashboard,
          ),
        ],
      ),
      body: Column(
        children: [
          Container(
            color: const Color(0xFF0D1526),
            padding: const EdgeInsets.fromLTRB(12, 6, 12, 12),
            child: Row(
              children: [
                _tabPill(0, 'Analytics & Goal', LucideIcons.barChart3),
                const SizedBox(width: 8),
                _tabPill(1, 'Vault & Doubts', LucideIcons.bookmark),
                const SizedBox(width: 8),
                _tabPill(2, 'Scholarships', LucideIcons.graduationCap),
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator(color: Color(0xFF10B981)))
                : RefreshIndicator(
                    onRefresh: _loadDashboard,
                    child: ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        if (_tabIndex == 0) _buildAnalyticsTab(student, activity7d, mastery, tests),
                        if (_tabIndex == 1) _buildVaultTab(bookmarks, doubts),
                        if (_tabIndex == 2) _buildScholarshipsTab(scholarships),
                      ],
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _tabPill(int idx, String label, IconData icon) {
    final active = _tabIndex == idx;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _tabIndex = idx),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 6),
          decoration: BoxDecoration(
            color: active ? const Color(0xFF10B981).withValues(alpha: 0.18) : const Color(0xFF131D33),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: active ? const Color(0xFF10B981) : Colors.white12),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 15, color: active ? const Color(0xFF34D399) : Colors.white60),
              const SizedBox(width: 5),
              Flexible(
                child: Text(
                  label,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w700,
                    color: active ? const Color(0xFF34D399) : Colors.white70,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildAnalyticsTab(
    Map<String, dynamic> student,
    List<Map> activity7d,
    List<Map> mastery,
    List<Map> tests,
  ) {
    final targetMins = (student['daily_target_minutes'] ?? 45) as num;
    final todayMins = (student['today_minutes'] ?? 0) as num;
    final streak = (student['current_streak'] ?? 0) as num;
    final xp = (student['total_xp'] ?? 100) as num;
    final acc = (student['avg_accuracy'] ?? 0) as num;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _card(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text('Daily Study Target ($todayMins / $targetMins min)', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15)),
                  Text('$xp XP · $streak d streak', style: const TextStyle(color: Color(0xFF34D399), fontWeight: FontWeight.w700, fontSize: 12)),
                ],
              ),
              const SizedBox(height: 10),
              LinearProgressIndicator(
                value: targetMins > 0 ? (todayMins / targetMins).clamp(0.0, 1.0).toDouble() : 0.0,
                backgroundColor: Colors.white12,
                color: const Color(0xFF10B981),
                minHeight: 9,
                borderRadius: BorderRadius.circular(8),
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [30, 45, 60, 90, 120].map((m) {
                  final sel = targetMins.toInt() == m;
                  return ChoiceChip(
                    label: Text('${m}m/day', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: sel ? Colors.black : Colors.white70)),
                    selected: sel,
                    selectedColor: const Color(0xFF10B981),
                    backgroundColor: const Color(0xFF131D33),
                    onSelected: (_) => _updateGoalMinutes(m),
                  );
                }).toList(),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        _card(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text('Last 7 Days Consistency', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15)),
                  Text('Accuracy $acc%', style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 12, fontWeight: FontWeight.w700)),
                ],
              ),
              const SizedBox(height: 12),
              Row(
                children: activity7d.map((c) {
                  final mins = (c['minutes_spent'] ?? 0) as num;
                  final lbl = (c['label'] ?? '').toString();
                  return Expanded(
                    child: Container(
                      margin: const EdgeInsets.symmetric(horizontal: 3),
                      padding: const EdgeInsets.symmetric(vertical: 8),
                      decoration: BoxDecoration(
                        color: mins >= 30
                            ? const Color(0xFF10B981).withValues(alpha: 0.28)
                            : mins > 0
                                ? const Color(0xFF10B981).withValues(alpha: 0.14)
                                : const Color(0xFF131D33),
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: mins > 0 ? const Color(0xFF10B981) : Colors.white12),
                      ),
                      child: Column(
                        children: [
                          Text(lbl, style: const TextStyle(color: Colors.white60, fontSize: 10)),
                          const SizedBox(height: 4),
                          Text('${mins}m', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 11)),
                        ],
                      ),
                    ),
                  );
                }).toList(),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        if ((_psycho['summary'] as Map?) != null) ...[
          _card(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('⏱️ Test Speed & Marks Guide', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15)),
                const SizedBox(height: 10),
                Row(
                  children: [
                    _psychTile('Avg Time / Q', '${(_psycho['summary']['avg_seconds_per_question'] ?? 0)}s', const Color(0xFF38BDF8)),
                    const SizedBox(width: 8),
                    _psychTile('Neg Lost', '-${(_psycho['summary']['negative_marks_lost'] ?? 0)}', const Color(0xFFF87171)),
                    const SizedBox(width: 8),
                    _psychTile('Rushed Wrong', '${(_psycho['summary']['rushed_wrong_count'] ?? 0)}', const Color(0xFFF59E0B)),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
        ],
        _card(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('📚 Subject Wise Marks', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15)),
              const SizedBox(height: 10),
              ...mastery.map((m) {
                final pct = ((m['accuracy_pct'] ?? 0) as num).toDouble();
                return Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text('${m['subject_name'] ?? 'Subject'}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13)),
                          Text('${pct.toStringAsFixed(0)}%', style: const TextStyle(color: Color(0xFF34D399), fontWeight: FontWeight.w800, fontSize: 12)),
                        ],
                      ),
                      const SizedBox(height: 5),
                      LinearProgressIndicator(
                        value: (pct / 100.0).clamp(0.03, 1.0),
                        backgroundColor: Colors.white12,
                        color: const Color(0xFF38BDF8),
                        minHeight: 7,
                        borderRadius: BorderRadius.circular(6),
                      ),
                    ],
                  ),
                );
              }),
            ],
          ),
        ),
        if (tests.isNotEmpty) ...[
          const SizedBox(height: 14),
          _card(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Recent Mock Tests', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15)),
                const SizedBox(height: 10),
                ...tests.map((t) => Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(child: Text('${t['test_title'] ?? 'Mock Test'}', style: const TextStyle(color: Colors.white70, fontSize: 13))),
                          Text('${t['accuracy_percentage'] ?? 0}% (${t['score'] ?? 0})', style: const TextStyle(color: Color(0xFF10B981), fontWeight: FontWeight.w700, fontSize: 12)),
                        ],
                      ),
                    )),
              ],
            ),
          ),
        ],
        const SizedBox(height: 14),
        _card(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('👪 Family Progress Report', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15)),
              const SizedBox(height: 4),
              const Text(
                'Auto-delivered every Sunday on ₹0 Telegram, or preview and share with parents anytime.',
                style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5),
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton(
                    onPressed: _loadingParentRep ? null : () => _loadParentReport(sendTelegram: false),
                    child: const Text('📊 Preview', style: TextStyle(fontSize: 11.5)),
                  ),
                  ElevatedButton(
                    onPressed: _loadingParentRep ? null : () => _loadParentReport(sendTelegram: true),
                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF0EA5E9), foregroundColor: Colors.white),
                    child: const Text('✈️ Telegram (₹0)', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                  ),
                  ElevatedButton(
                    onPressed: () async {
                      if (_parentReportText.isEmpty) await _loadParentReport(sendTelegram: false);
                      if (_parentReportText.isNotEmpty) {
                        await launchUrl(
                          Uri.parse('https://wa.me/?text=${Uri.encodeComponent(_parentReportText)}'),
                          mode: LaunchMode.externalApplication,
                        );
                      }
                    },
                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black),
                    child: const Text('💬 WhatsApp Share', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800)),
                  ),
                ],
              ),
              if (_parentReportText.isNotEmpty) ...[
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(color: const Color(0xFF080E1A), borderRadius: BorderRadius.circular(10)),
                  child: Text(_parentReportText, style: const TextStyle(color: Colors.white70, fontSize: 11.5, height: 1.4)),
                ),
              ],
            ],
          ),
        ),
      ],
    );
  }

  Widget _psychTile(String label, String val, Color accent) => Expanded(
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
          decoration: BoxDecoration(color: const Color(0xFF131D33), borderRadius: BorderRadius.circular(11)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: const TextStyle(color: Colors.white60, fontSize: 10)),
              const SizedBox(height: 2),
              Text(val, style: TextStyle(color: accent, fontSize: 14, fontWeight: FontWeight.w900)),
            ],
          ),
        ),
      );

  Widget _buildVaultTab(List<Map> bookmarks, List<Map> doubts) {
    final filtered = bookmarks.where((b) => _bookmarkFilter == 'all' || b['item_type'] == _bookmarkFilter).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (_dueRevision.isNotEmpty) ...[
          _card(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('🔁 Wrong Answers to Revise (${_dueRevision.length})', style: const TextStyle(color: Color(0xFF34D399), fontWeight: FontWeight.w800, fontSize: 15)),
                const SizedBox(height: 8),
                ..._dueRevision.take(4).map((r) => Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Container(
                        padding: const EdgeInsets.all(11),
                        decoration: BoxDecoration(color: const Color(0xFF131D33), borderRadius: BorderRadius.circular(12)),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('${r['subject'] ?? ''} · Every ${r['interval_days'] ?? 1}d', style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 11, fontWeight: FontWeight.w700)),
                            const SizedBox(height: 4),
                            Text('${r['front_text'] ?? ''}', style: const TextStyle(color: Colors.white, fontSize: 13, fontWeight: FontWeight.w700)),
                            const SizedBox(height: 4),
                            Text('${r['back_text'] ?? ''}', style: const TextStyle(color: Colors.white70, fontSize: 12)),
                            const SizedBox(height: 8),
                            Row(
                              children: [
                                OutlinedButton(onPressed: () => _reviewRevisionCard('${r['id']}', 'hard'), child: const Text('Hard', style: TextStyle(fontSize: 11))),
                                const SizedBox(width: 6),
                                OutlinedButton(onPressed: () => _reviewRevisionCard('${r['id']}', 'good'), child: const Text('Good', style: TextStyle(fontSize: 11))),
                                const SizedBox(width: 6),
                                ElevatedButton(
                                  onPressed: () => _reviewRevisionCard('${r['id']}', 'easy'),
                                  style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black),
                                  child: const Text('Easy', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    )),
              ],
            ),
          ),
          const SizedBox(height: 14),
        ],
        _card(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Save Formula / Revision Note', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15)),
              const SizedBox(height: 10),
              TextField(controller: _subjCtrl, style: const TextStyle(color: Colors.white), decoration: _inputDeco('Subject (e.g. Physics, Maths)')),
              const SizedBox(height: 8),
              TextField(controller: _titleCtrl, style: const TextStyle(color: Colors.white), decoration: _inputDeco('Formula / Topic Title')),
              const SizedBox(height: 8),
              TextField(controller: _noteCtrl, maxLines: 2, style: const TextStyle(color: Colors.white), decoration: _inputDeco('Equation, shortcut or revision point...')),
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  onPressed: _addFormulaBookmark,
                  icon: const Icon(LucideIcons.bookmarkPlus, size: 16),
                  label: const Text('Save to Revision Vault'),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF10B981),
                    foregroundColor: Colors.black,
                    textStyle: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        Wrap(
          spacing: 8,
          children: ['all', 'question', 'formula'].map((f) {
            final sel = _bookmarkFilter == f;
            return ChoiceChip(
              label: Text(f == 'all' ? 'All' : (f == 'question' ? 'Questions' : 'Formulas')),
              selected: sel,
              selectedColor: const Color(0xFF10B981),
              onSelected: (_) => setState(() => _bookmarkFilter = f),
            );
          }).toList(),
        ),
        const SizedBox(height: 10),
        if (filtered.isEmpty)
          _card(child: const Text('No saved bookmarks yet. Save formulas above or bookmark questions during mock reviews.', style: TextStyle(color: Colors.white60, fontSize: 13)))
        else
          ...filtered.map((b) {
            final contentMap = b['content_json'] is Map ? (b['content_json'] as Map) : {};
            final txt = (contentMap['text'] ?? '').toString();
            return Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: _card(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(child: Text('${b['title'] ?? ''}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 14))),
                        IconButton(
                          icon: const Icon(LucideIcons.trash2, color: Colors.redAccent, size: 18),
                          onPressed: () => _deleteBookmark('${b['id'] ?? ''}'),
                        ),
                      ],
                    ),
                    Text('${b['subject'] ?? 'General'}', style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 11, fontWeight: FontWeight.w700)),
                    if (txt.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Text(txt, style: const TextStyle(color: Colors.white70, fontSize: 12.5)),
                    ],
                  ],
                ),
              ),
            );
          }),
        const SizedBox(height: 16),
        const Text('Recent Solved AI Doubts', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 15)),
        const SizedBox(height: 8),
        if (doubts.isEmpty)
          _card(child: const Text('Ask questions in AI Doubt Solver to auto-save revision threads here.', style: TextStyle(color: Colors.white60, fontSize: 13)))
        else
          ...doubts.map((d) => Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _card(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Q: ${d['question_text'] ?? ''}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13)),
                      const SizedBox(height: 5),
                      Text('A: ${d['ai_answer'] ?? ''}', maxLines: 4, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white70, fontSize: 12)),
                    ],
                  ),
                ),
              )),
      ],
    );
  }

  Widget _buildScholarshipsTab(List<Map> scholarships) {
    return Column(
      children: scholarships.map((s) {
        final code = (s['id'] ?? '').toString();
        final st = s['saved_status']?.toString();
        final isApplied = st == 'applied';
        final portal = (s['portal'] ?? '').toString();
        return Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: _card(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${s['name_ta'] ?? s['name_en'] ?? ''}', style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 14)),
                const SizedBox(height: 4),
                Text('${s['name_en'] ?? ''} · ${s['eligibility'] ?? ''}', style: const TextStyle(color: Colors.white70, fontSize: 12)),
                const SizedBox(height: 10),
                Row(
                  children: [
                    if (portal.isNotEmpty)
                      OutlinedButton.icon(
                        onPressed: () => launchUrl(Uri.parse(portal), mode: LaunchMode.externalApplication),
                        icon: const Icon(LucideIcons.externalLink, size: 14),
                        label: const Text('Apply Portal'),
                      ),
                    const SizedBox(width: 8),
                    ElevatedButton.icon(
                      onPressed: () => _toggleScholarship(code, st),
                      icon: Icon(isApplied ? LucideIcons.checkCircle2 : LucideIcons.bookmark, size: 14),
                      label: Text(isApplied ? 'Applied' : 'Track / Apply'),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: isApplied ? const Color(0xFF10B981) : const Color(0xFF1E293B),
                        foregroundColor: isApplied ? Colors.black : Colors.white,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        );
      }).toList(),
    );
  }

  Widget _card({required Widget child}) => Container(
        width: double.infinity,
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: const Color(0xFF0E1729),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: Colors.white12),
        ),
        child: child,
      );

  InputDecoration _inputDeco(String hint) => InputDecoration(
        hintText: hint,
        hintStyle: const TextStyle(color: Colors.white38, fontSize: 12.5),
        filled: true,
        fillColor: const Color(0xFF131D33),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
        contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      );
}
