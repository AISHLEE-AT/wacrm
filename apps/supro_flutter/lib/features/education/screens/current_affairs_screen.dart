import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../../core/env.dart';

class CurrentAffairsScreen extends StatefulWidget {
  const CurrentAffairsScreen({super.key});

  @override
  State<CurrentAffairsScreen> createState() => _CurrentAffairsScreenState();
}

class _CurrentAffairsScreenState extends State<CurrentAffairsScreen> {
  bool _loading = true;
  bool _marking = false;
  String _scope = '';
  String _phone = '';
  String _track = 'class_10';
  String _date = '';
  List<Map<String, dynamic>> _items = [];

  @override
  void initState() {
    super.initState();
    _loadFeed();
  }

  Future<void> _loadFeed() async {
    setState(() => _loading = true);
    try {
      final prefs = await SharedPreferences.getInstance();
      _phone = (prefs.getString('user_phone') ?? prefs.getString('user-phone') ?? '').trim();
      final roleClass = prefs.getString('student-academic-class') ?? prefs.getString('supro_role_id') ?? 'class_10';
      if (roleClass.isNotEmpty && roleClass != 'student') _track = roleClass;
      final base = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
      final uri = Uri.parse(
        '$base/api/edu/current-affairs?track=${Uri.encodeComponent(_track)}${_scope.isNotEmpty ? '&scope=${Uri.encodeComponent(_scope)}' : ''}',
      );
      final res = await http.get(uri).timeout(const Duration(seconds: 10));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        final rawItems = (data['items'] as List?) ?? [];
        if (mounted) {
          setState(() {
            _date = (data['date'] ?? '').toString();
            _items = rawItems.map((e) => Map<String, dynamic>.from(e as Map)).toList();
          });
        }
      }
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _markFeedComplete() async {
    if (_phone.length < 10) return;
    setState(() => _marking = true);
    try {
      final base = AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';
      await http.post(
        Uri.parse('$base/api/edu/spoonfeed/complete'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'phone': _phone, 'step_key': 'feed'}),
      ).timeout(const Duration(seconds: 8));
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Morning Knowledge Feed marked complete (+20 XP)!')),
        );
      }
    } catch (_) {}
    if (mounted) setState(() => _marking = false);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF060A14),
      appBar: AppBar(
        backgroundColor: const Color(0xFF0D1526),
        leading: IconButton(
          icon: const Icon(LucideIcons.arrowLeft, color: Colors.white),
          onPressed: () => context.canPop() ? context.pop() : context.go('/'),
        ),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('AISOLOGY Daily CA & Digests', style: TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w800)),
            Text('The Study of Super-Intelligence${_date.isNotEmpty ? ' · $_date' : ''}', style: const TextStyle(color: Color(0xFF10B981), fontSize: 10.5)),
          ],
        ),
        actions: [
          IconButton(icon: const Icon(LucideIcons.refreshCw, color: Colors.white70, size: 19), onPressed: _loadFeed),
        ],
      ),
      body: Column(
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.fromLTRB(14, 10, 14, 8),
            child: Row(
              children: [
                _scopeChip('', 'My Track'),
                _scopeChip('upsc', 'UPSC CA & Polity'),
                _scopeChip('tnpsc', 'TNPSC Unit 8 & 9'),
                _scopeChip('entrance', 'NEET / JEE Bite'),
                _scopeChip('school', 'Class 6–12'),
                _scopeChip('primary', 'LKG–5 Phonics'),
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator(color: Color(0xFF10B981)))
                : RefreshIndicator(
                    onRefresh: _loadFeed,
                    child: ListView(
                      padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
                      children: [
                        if (_phone.length >= 10)
                          Padding(
                            padding: const EdgeInsets.only(bottom: 12),
                            child: ElevatedButton.icon(
                              onPressed: _marking ? null : _markFeedComplete,
                              style: ElevatedButton.styleFrom(
                                backgroundColor: const Color(0xFF10B981),
                                foregroundColor: Colors.black,
                                textStyle: const TextStyle(fontWeight: FontWeight.w800),
                                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                              ),
                              icon: const Icon(LucideIcons.checkCircle2, size: 17),
                              label: Text(_marking ? 'Syncing...' : 'Mark Step 1 Done (+20 XP)'),
                            ),
                          ),
                        if (_items.isEmpty)
                          const Padding(
                            padding: EdgeInsets.all(24),
                            child: Center(child: Text('No daily digest items available right now.', style: TextStyle(color: Colors.white60))),
                          )
                        else
                          ..._items.map(_buildFeedCard),
                      ],
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _scopeChip(String val, String label) {
    final sel = _scope == val;
    return Padding(
      padding: const EdgeInsets.only(right: 8),
      child: ChoiceChip(
        label: Text(label, style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: sel ? Colors.black : Colors.white70)),
        selected: sel,
        selectedColor: const Color(0xFF10B981),
        backgroundColor: const Color(0xFF0E1729),
        onSelected: (_) {
          setState(() => _scope = val);
          _loadFeed();
        },
      ),
    );
  }

  Widget _buildFeedCard(Map<String, dynamic> it) {
    final bits = ((it['prelim_bits_json'] as List?) ?? []).map((e) => e.toString()).toList();
    final mains = it['mains_insights_json'] is Map ? Map<String, dynamic>.from(it['mains_insights_json'] as Map) : <String, dynamic>{};
    final titleTa = (it['title_ta'] ?? '').toString();
    final bookRef = (it['book_ref'] ?? '').toString();

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(15),
      decoration: BoxDecoration(
        color: const Color(0xFF0E1729),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: Colors.white12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
            decoration: BoxDecoration(color: const Color(0x28F59E0B), borderRadius: BorderRadius.circular(999)),
            child: Text('${it['category_tag'] ?? 'Digest'}', style: const TextStyle(color: Color(0xFFF59E0B), fontSize: 10.5, fontWeight: FontWeight.w800)),
          ),
          const SizedBox(height: 8),
          Text('${it['title_en'] ?? ''}', style: const TextStyle(color: Colors.white, fontSize: 15.5, fontWeight: FontWeight.w800)),
          if (titleTa.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(titleTa, style: const TextStyle(color: Color(0xFF34D399), fontSize: 13, fontWeight: FontWeight.w700)),
          ],
          if (bits.isNotEmpty) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(11),
              decoration: BoxDecoration(color: const Color(0xFF131D33), borderRadius: BorderRadius.circular(12)),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('📌 Prelim / Key Facts', style: TextStyle(color: Color(0xFF38BDF8), fontSize: 12, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 6),
                  ...bits.map((b) => Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: Text('• $b', style: const TextStyle(color: Colors.white, fontSize: 12.5, height: 1.4)),
                      )),
                ],
              ),
            ),
          ],
          if ((mains['context'] ?? '').toString().isNotEmpty) ...[
            const SizedBox(height: 9),
            Text(
              '🏛️ ${mains['paper'] ?? 'Analytical Insight'}: ${mains['context']} ${(mains['way_forward'] ?? '').toString().isNotEmpty ? 'Way Forward: ${mains['way_forward']}' : ''}',
              style: const TextStyle(color: Colors.white70, fontSize: 12.5, height: 1.4),
            ),
          ],
          if (bookRef.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text('📖 Reference: $bookRef', style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 11.5, fontWeight: FontWeight.w600)),
          ],
        ],
      ),
    );
  }
}
