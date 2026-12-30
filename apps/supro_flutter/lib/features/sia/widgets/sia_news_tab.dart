import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/env.dart';

class SiaNewsTab extends StatefulWidget {
  final String userPhone;
  final bool isTa;
  final VoidCallback onNeedsGeminiKey;

  const SiaNewsTab({
    super.key,
    required this.userPhone,
    required this.isTa,
    required this.onNeedsGeminiKey,
  });

  @override
  State<SiaNewsTab> createState() => _SiaNewsTabState();
}

class _SiaNewsTabState extends State<SiaNewsTab> with AutomaticKeepAliveClientMixin {
  String _category = 'all';
  bool _loading = true;
  List<Map<String, dynamic>> _articles = [];
  final Map<int, String> _explanations = {};
  final Set<int> _loadingIdx = {};

  String get _base => AppEnv.apiUrl.isNotEmpty ? AppEnv.apiUrl : 'https://api.aisology.win';

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    _loadNews();
  }

  Future<void> _loadNews({bool refresh = false}) async {
    setState(() => _loading = true);
    try {
      final res = await http
          .get(Uri.parse('$_base/api/sia/toolbox/news?category=$_category&refresh=${refresh ? '1' : '0'}'))
          .timeout(const Duration(seconds: 9));
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body) as Map<String, dynamic>;
        final raw = (data['articles'] as List?) ?? [];
        if (mounted) {
          setState(() {
            _articles = raw.map((e) => Map<String, dynamic>.from(e as Map)).toList();
            _explanations.clear();
          });
        }
      }
    } catch (_) {}
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _explainArticle(int idx, String mode) async {
    if (idx < 0 || idx >= _articles.length || _loadingIdx.contains(idx)) return;
    final art = _articles[idx];
    setState(() => _loadingIdx.add(idx));
    try {
      final res = await http
          .post(
            Uri.parse('$_base/api/sia/toolbox/news/explain'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'phone': widget.userPhone,
              'title': art['title'] ?? '',
              'link': art['link'] ?? '',
              'snippet': art['snippet'] ?? '',
              'mode': mode,
              'language': widget.isTa ? 'ta' : 'en',
            }),
          )
          .timeout(const Duration(seconds: 25));
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      if (data['needs_gemini_key'] == true) {
        widget.onNeedsGeminiKey();
      }
      if (mounted) {
        setState(() {
          _explanations[idx] = (data['reply'] ?? data['error'] ?? 'Could not explain article.').toString();
        });
      }
    } catch (e) {
      if (mounted) setState(() => _explanations[idx] = 'Network error: $e');
    } finally {
      if (mounted) setState(() => _loadingIdx.remove(idx));
    }
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final cats = [
      {'k': 'all', 'lbl': '🌍 All'},
      {'k': 'education', 'lbl': '🎓 Exams'},
      {'k': 'tn', 'lbl': '🏛️ TN'},
      {'k': 'india', 'lbl': '🇮🇳 India'},
      {'k': 'tech', 'lbl': '💡 Tech'},
    ];
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 12, 6),
          child: Row(
            children: [
              Expanded(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: cats.map((c) {
                      final active = _category == c['k'];
                      return Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ChoiceChip(
                          label: Text(c['lbl']!, style: TextStyle(fontSize: 11.5, color: active ? Colors.black : Colors.white, fontWeight: FontWeight.w700)),
                          selected: active,
                          selectedColor: const Color(0xFF10B981),
                          backgroundColor: const Color(0xFF0F172A),
                          onSelected: (_) {
                            setState(() => _category = c['k']!);
                            _loadNews();
                          },
                        ),
                      );
                    }).toList(),
                  ),
                ),
              ),
              IconButton(
                icon: const Icon(LucideIcons.refreshCw, size: 17, color: Color(0xFF38BDF8)),
                onPressed: () => _loadNews(refresh: true),
              ),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator(color: Color(0xFF10B981)))
              : _articles.isEmpty
                  ? const Center(child: Text('No news headlines right now.', style: TextStyle(color: Color(0xFF94A3B8))))
                  : ListView.builder(
                      padding: const EdgeInsets.fromLTRB(12, 4, 12, 16),
                      itemCount: _articles.length,
                      itemBuilder: (ctx, i) {
                        final n = _articles[i];
                        final exp = _explanations[i];
                        final busy = _loadingIdx.contains(i);
                        final link = (n['link'] ?? '').toString().trim();
                        return Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(13),
                          decoration: BoxDecoration(
                            color: const Color(0xFF0D1526),
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(color: const Color(0xFF1E293B)),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                                children: [
                                  Container(
                                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                                    decoration: BoxDecoration(color: const Color(0x1F38BDF8), borderRadius: BorderRadius.circular(8)),
                                    child: Text('${n['source'] ?? 'News'}', style: const TextStyle(color: Color(0xFF38BDF8), fontSize: 10, fontWeight: FontWeight.w800)),
                                  ),
                                  Text('${n['published_at'] ?? ''}'.split(' ').take(4).join(' '), style: const TextStyle(color: Color(0xFF64748B), fontSize: 10)),
                                ],
                              ),
                              const SizedBox(height: 6),
                              Text('${n['title'] ?? ''}', style: const TextStyle(color: Colors.white, fontSize: 13.5, fontWeight: FontWeight.w800)),
                              if ((n['title_ta'] ?? '').toString().isNotEmpty) ...[
                                const SizedBox(height: 3),
                                Text('${n['title_ta']}', style: const TextStyle(color: Color(0xFF34D399), fontSize: 12)),
                              ],
                              if ((n['snippet'] ?? '').toString().isNotEmpty) ...[
                                const SizedBox(height: 4),
                                Text('${n['snippet']}', style: const TextStyle(color: Color(0xFF94A3B8), fontSize: 11.5), maxLines: 3, overflow: TextOverflow.ellipsis),
                              ],
                              const SizedBox(height: 8),
                              Wrap(
                                spacing: 8,
                                runSpacing: 6,
                                children: [
                                  ElevatedButton.icon(
                                    onPressed: busy ? null : () => _explainArticle(i, 'summary'),
                                    style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.black, padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6)),
                                    icon: const Icon(LucideIcons.sparkles, size: 13),
                                    label: Text(busy ? 'Reading...' : 'AI Summary', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800)),
                                  ),
                                  OutlinedButton(
                                    onPressed: busy ? null : () => _explainArticle(i, 'detailed'),
                                    style: OutlinedButton.styleFrom(foregroundColor: const Color(0xFF38BDF8), side: const BorderSide(color: Color(0x5538BDF8)), padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6)),
                                    child: const Text('Detailed Explain', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
                                  ),
                                  if (link.isNotEmpty)
                                    TextButton(
                                      onPressed: () => launchUrl(Uri.parse(link), mode: LaunchMode.externalApplication),
                                      child: const Text('Read ↗', style: TextStyle(color: Color(0xFF94A3B8), fontSize: 11)),
                                    ),
                                ],
                              ),
                              if (exp != null && exp.isNotEmpty) ...[
                                const SizedBox(height: 8),
                                Container(
                                  width: double.infinity,
                                  padding: const EdgeInsets.all(10),
                                  decoration: BoxDecoration(color: const Color(0xFF060A14), borderRadius: BorderRadius.circular(10), border: Border.all(color: const Color(0x4410B981))),
                                  child: Text(exp, style: const TextStyle(color: Color(0xFFE2E8F0), fontSize: 12, height: 1.4)),
                                ),
                              ],
                            ],
                          ),
                        );
                      },
                    ),
        ),
      ],
    );
  }
}
